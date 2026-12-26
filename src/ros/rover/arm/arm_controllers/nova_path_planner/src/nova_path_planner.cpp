/*
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
Monash Nova Rover Team

PACKAGE:     nova_path_planner
AUTHOR:      Bailey Chessum
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
*/

#include "nova_path_planner/nova_path_planner.hpp"

#include <algorithm>
#include <cassert>
#include <cmath>
#include <memory>
#include <thread>
#include <utility>
#include <vector>

#include "hardware_interface/types/hardware_interface_type_values.hpp"
#include "lifecycle_msgs/msg/state.hpp"
#include "pluginlib/class_list_macros.hpp"
#include "rclcpp/logging.hpp"
#include "tf2_eigen/tf2_eigen.hpp"
#include "tf2_geometry_msgs/tf2_geometry_msgs.hpp"

#include "arm_kinematics/collision/collision_utilities.hpp"
#include "arm_kinematics/forward/frame_definitions.hpp"
#include "arm_kinematics/joint_map/state_interface_definition.hpp"
#include "arm_kinematics/ros2_control/interface_names.hpp"
#include "arm_kinematics/ros2_control/interface_refs.hpp"

using std::placeholders::_1;
using std::placeholders::_2;

namespace nova_path_planner
{
using controller_interface::interface_configuration_type;
using controller_interface::InterfaceConfiguration;
using lifecycle_msgs::msg::State;

NovaPathPlanner::NovaPathPlanner()
: controller_interface::ControllerInterface()
{
}

controller_interface::CallbackReturn NovaPathPlanner::on_init()
{
  try {
    param_listener_ = std::make_shared<ParamListener>(get_node());
    params_ = param_listener_->get_params();
  }
  catch (const std::exception & e) {
    fprintf(stderr, "Exception thrown during init stage with message: %s\n", e.what());
    return controller_interface::CallbackReturn::ERROR;
  }

  return controller_interface::CallbackReturn::SUCCESS;
}

InterfaceConfiguration NovaPathPlanner::command_interface_configuration() const
{
  return {
    interface_configuration_type::INDIVIDUAL,
    arm_kinematics::ros2_control::command_interface_names(
      params_.joint_names,
      hardware_interface::HW_IF_POSITION,
      params_.chained_controller_name),
  };
}

InterfaceConfiguration NovaPathPlanner::state_interface_configuration() const
{
  return {
    interface_configuration_type::INDIVIDUAL,
    arm_kinematics::ros2_control::state_interface_names(
      params_.joint_names,
      {hardware_interface::HW_IF_POSITION}),
  };
}

controller_interface::return_type NovaPathPlanner::update(
  const rclcpp::Time &,
  const rclcpp::Duration &)
{
  const auto logger = get_node()->get_logger();
  if (get_lifecycle_state().id() == State::PRIMARY_STATE_INACTIVE) {
    if (!is_halted) {
      halt();
      is_halted = true;
    }
    return controller_interface::return_type::OK;
  }

  if (clear_path_requested_.exchange(false, std::memory_order_acq_rel)) {
    pending_path_ptr_.set(nullptr);
    active_path_.reset();
    active_path_index_ = 0;
    remaining_path_points_.store(0, std::memory_order_release);
    is_path_being_executed_.store(false, std::memory_order_release);
    return controller_interface::return_type::OK;
  }

  if (!active_path_) {
    std::shared_ptr<const PlannedPath> pending_path;
    pending_path_ptr_.get(pending_path);
    if (pending_path) {
      active_path_ = std::move(pending_path);
      active_path_index_ = 0;
      pending_path_ptr_.set(nullptr);
      remaining_path_points_.store(active_path_->points.size(), std::memory_order_release);
    }
  }

  if (!active_path_ || active_path_->points.empty()) {
    RCLCPP_DEBUG_THROTTLE(logger, *get_node()->get_clock(), 2000, "Executor has no points to send.");
    return controller_interface::return_type::OK;
  }

  if (active_path_index_ >= active_path_->points.size()) {
    active_path_.reset();
    active_path_index_ = 0;
    remaining_path_points_.store(0, std::memory_order_release);
    is_path_being_executed_.store(false, std::memory_order_release);
    return controller_interface::return_type::OK;
  }

  const auto remaining_before_pop = active_path_->points.size() - active_path_index_;
  const auto & command = active_path_->points[active_path_index_];
  ++active_path_index_;

  RCLCPP_INFO_THROTTLE(
    logger,
    *get_node()->get_clock(),
    10,
    "Sending path point to the command interfaces. (%zu points remaining before consume)",
    remaining_before_pop);

  for (std::size_t i = 0; i < command.size(); ++i) {
    (void)registered_joint_handles_[i].command.get().set_value(command[i]);
  }

  const auto remaining_after_pop = active_path_->points.size() - active_path_index_;
  remaining_path_points_.store(remaining_after_pop, std::memory_order_release);
  if (remaining_after_pop == 0) {
    active_path_.reset();
    active_path_index_ = 0;
    is_path_being_executed_.store(false, std::memory_order_release);
  }

  return controller_interface::return_type::OK;
}

controller_interface::CallbackReturn NovaPathPlanner::on_configure(const rclcpp_lifecycle::State &)
{
  const auto logger = get_node()->get_logger();
  RCLCPP_INFO(logger, "On configure");

  if (param_listener_->is_old(params_)) {
    params_ = param_listener_->get_params();
  }

  if (params_.joint_names.empty()) {
    RCLCPP_ERROR(logger, "Joint names parameter is empty.");
    return controller_interface::CallbackReturn::ERROR;
  }
  if (params_.base_link_name.empty()) {
    RCLCPP_ERROR(logger, "base_link_name parameter is empty.");
    return controller_interface::CallbackReturn::ERROR;
  }
  if (params_.ee_link_name.empty()) {
    RCLCPP_ERROR(logger, "ee_link_name parameter is empty.");
    return controller_interface::CallbackReturn::ERROR;
  }
  if (params_.kinematics_output_target_frame.empty()) {
    RCLCPP_ERROR(logger, "kinematics_output_target_frame parameter is empty.");
    return controller_interface::CallbackReturn::ERROR;
  }
  if (params_.task_action_name.empty()) {
    RCLCPP_ERROR(logger, "task_action_name parameter is empty.");
    return controller_interface::CallbackReturn::ERROR;
  }
  if (params_.joint_action_name.empty()) {
    RCLCPP_ERROR(logger, "joint_action_name parameter is empty.");
    return controller_interface::CallbackReturn::ERROR;
  }
  if (params_.self_intersection_max_step_size <= 0.0) {
    RCLCPP_ERROR(logger, "self_intersection_max_step_size must be > 0.");
    return controller_interface::CallbackReturn::ERROR;
  }

  if (!reset()) {
    return controller_interface::CallbackReturn::ERROR;
  }

  const std::string robot_description = get_robot_description();
  if (robot_description.empty()) {
    RCLCPP_ERROR(logger, "robot_description is empty.");
    return controller_interface::CallbackReturn::ERROR;
  }

  target_pose_tf_broadcaster_ =
    std::make_shared<tf2_ros::TransformBroadcaster>(tf2_ros::TransformBroadcaster(*get_node()));

  kinematics_.emplace();
  kinematics_->loader = arm_kinematics::PluginLoader{*get_node(), robot_description};

  kinematics_->fk = kinematics_->loader.make_fk();
  if (!kinematics_->fk) {
    RCLCPP_ERROR(logger, "Failed to create FK plugin.");
    return controller_interface::CallbackReturn::ERROR;
  }

  kinematics_->ik = kinematics_->loader.make_ik();
  if (!kinematics_->ik) {
    RCLCPP_ERROR(logger, "Failed to create IK plugin.");
    return controller_interface::CallbackReturn::ERROR;
  }

  for (const auto & joint_name : params_.joint_names) {
    const auto it = params_.joint_limits.joint_names_map.find(joint_name);
    if (it == params_.joint_limits.joint_names_map.end()) {
      RCLCPP_ERROR(logger, "Joint '%s' not found in joint_limits.", joint_name.c_str());
      return controller_interface::CallbackReturn::ERROR;
    }
    if (!(it->second.min_position < it->second.max_position)) {
      RCLCPP_ERROR(
        logger, "Joint '%s' min_position must be < max_position.", joint_name.c_str());
      return controller_interface::CallbackReturn::ERROR;
    }
    if (!(it->second.max_velocity > 0.0)) {
      RCLCPP_ERROR(logger, "Joint '%s' max_velocity must be > 0.", joint_name.c_str());
      return controller_interface::CallbackReturn::ERROR;
    }
    max_joint_velocities.push_back(it->second.max_velocity);
  }

  const auto & four_bar = params_.four_bar_limit;

  if (four_bar.joint_a == four_bar.joint_b) {
    RCLCPP_ERROR(
      logger,
      "four_bar_limit.joint_a and joint_b must be different joints (both are '%s').",
      four_bar.joint_a.c_str());
    return controller_interface::CallbackReturn::ERROR;
  }

  if (!(four_bar.min_difference < four_bar.max_difference)) {
    RCLCPP_ERROR(
      logger,
      "four_bar_limit.min_difference (%f) must be < max_difference (%f).",
      four_bar.min_difference,
      four_bar.max_difference);
    return controller_interface::CallbackReturn::ERROR;
  }

  const auto it_a = std::find(params_.joint_names.begin(), params_.joint_names.end(), four_bar.joint_a);
  if (it_a == params_.joint_names.end()) {
    RCLCPP_ERROR(
      logger,
      "four_bar_limit.joint_a '%s' not found in joint_names.",
      four_bar.joint_a.c_str());
    return controller_interface::CallbackReturn::ERROR;
  }

  const auto it_b = std::find(params_.joint_names.begin(), params_.joint_names.end(), four_bar.joint_b);
  if (it_b == params_.joint_names.end()) {
    RCLCPP_ERROR(
      logger,
      "four_bar_limit.joint_b '%s' not found in joint_names.",
      four_bar.joint_b.c_str());
    return controller_interface::CallbackReturn::ERROR;
  }

  four_bar_joint_a_idx_ = static_cast<std::size_t>(std::distance(params_.joint_names.begin(), it_a));
  four_bar_joint_b_idx_ = static_cast<std::size_t>(std::distance(params_.joint_names.begin(), it_b));

  auto collision_config = arm_kinematics::read_collision_config(
    get_node()->get_node_parameters_interface());
  auto collision_result = arm_kinematics::make_collision_manager(
    kinematics_->loader,
    kinematics_->fk,
    params_.joint_names,
    collision_config);
  if (!collision_result) {
    RCLCPP_ERROR(
      logger,
      "Failed to build collision manager: %s",
      collision_result.error().format().c_str());
    return controller_interface::CallbackReturn::ERROR;
  }
  kinematics_->collision_manager = std::move(*collision_result);

  std::vector<arm_kinematics::NamedStateInterfaceDefinition> named_inputs;
  named_inputs.reserve(params_.joint_names.size());
  for (const auto & joint_name : params_.joint_names) {
    named_inputs.emplace_back(joint_name, arm_kinematics::InterfaceId::Position());
  }

  auto ee_tree_result = kinematics_->fk->make_tree(
    arm_kinematics::span<const arm_kinematics::NamedStateInterfaceDefinition>(
      named_inputs.data(), named_inputs.size()),
    params_.base_link_name,
    arm_kinematics::FrameDefinitions{params_.ee_link_name});
  if (!ee_tree_result) {
    RCLCPP_ERROR(
      logger,
      "Failed to build FK tree for ee_link_name '%s': %s",
      params_.ee_link_name.c_str(),
      ee_tree_result.error().format().c_str());
    return controller_interface::CallbackReturn::ERROR;
  }
  kinematics_->ee_tree = arm_kinematics::ForwardKinematicsPlugin::Tree::SharedPtr(
    std::move(ee_tree_result->tree));

  current_joint_state_values_.assign(params_.joint_names.size(), 0.0);
  action_joint_state_values_.assign(params_.joint_names.size(), 0.0);
  ik_solution_.assign(params_.joint_names.size(), 0.0);
  pending_path_ptr_.set(nullptr);
  active_path_.reset();
  active_path_index_ = 0;
  clear_path_requested_.store(false, std::memory_order_release);
  remaining_path_points_.store(0, std::memory_order_release);
  has_target_pose_ = false;

  return controller_interface::CallbackReturn::SUCCESS;
}

controller_interface::CallbackReturn NovaPathPlanner::configure_joints()
{
  const auto logger = get_node()->get_logger();
  RCLCPP_INFO(logger, "Configure joints");

  if (params_.joint_names.empty()) {
    RCLCPP_ERROR(logger, "No joint names specified.");
    return controller_interface::CallbackReturn::ERROR;
  }

  if (!registered_joint_handles_.empty()) {
    RCLCPP_ERROR(logger, "registered_joint_handles_ was not empty. Clearing stale handles.");
    registered_joint_handles_.clear();
  }

  std::vector<arm_kinematics::NamedStateInterfaceDefinition> state_defs;
  state_defs.reserve(params_.joint_names.size());
  for (const auto & joint_name : params_.joint_names) {
    state_defs.emplace_back(joint_name, arm_kinematics::InterfaceId::Position());
  }

  auto state_refs_result = arm_kinematics::ros2_control::find_state_interface_refs(
    state_interfaces_,
    arm_kinematics::span<const arm_kinematics::NamedStateInterfaceDefinition>(
      state_defs.data(), state_defs.size()));
  if (!state_refs_result) {
    state_refs_result.error().log(logger);
    return controller_interface::CallbackReturn::ERROR;
  }

  const auto command_names = arm_kinematics::ros2_control::command_interface_names(
    params_.joint_names,
    hardware_interface::HW_IF_POSITION,
    params_.chained_controller_name);
  auto command_refs_result = arm_kinematics::ros2_control::find_command_interface_refs(
    command_interfaces_,
    arm_kinematics::span<const std::string>(command_names.data(), command_names.size()));
  if (!command_refs_result) {
    command_refs_result.error().log(logger);
    return controller_interface::CallbackReturn::ERROR;
  }

  registered_joint_handles_.reserve(params_.joint_names.size());
  for (std::size_t i = 0; i < params_.joint_names.size(); ++i) {
    registered_joint_handles_.push_back(JointHandle{
      params_.joint_names[i],
      std::cref(state_refs_result.value()[i].get()),
      std::ref(command_refs_result.value()[i].get()),
    });
  }

  return controller_interface::CallbackReturn::SUCCESS;
}

controller_interface::CallbackReturn NovaPathPlanner::on_activate(const rclcpp_lifecycle::State &)
{
  const auto logger = get_node()->get_logger();
  RCLCPP_INFO(logger, "On activate");

  const auto joints_result = configure_joints();
  if (joints_result == controller_interface::CallbackReturn::ERROR) {
    RCLCPP_ERROR(logger, "Some joint interfaces are non existent.");
    return controller_interface::CallbackReturn::ERROR;
  }

  if (!kinematics_ || !kinematics_->ee_tree || !kinematics_->ik) {
    RCLCPP_ERROR(logger, "Kinematics were not configured before activation.");
    return controller_interface::CallbackReturn::ERROR;
  }

  is_halted = false;

  read_state_pos_values(current_joint_state_values_);
  kinematics_->ee_tree->position_fk(current_joint_state_values_, fk_pose_buffer_);

  for (auto & joint : registered_joint_handles_) {
    (void)joint.command.get().set_value(joint.state_pos.get().get_value());
  }

  task_server_ = rclcpp_action::create_server<ArmPlanTaskPath>(
    get_node(),
    params_.task_action_name,
    std::bind(&NovaPathPlanner::handle_action_goal<ArmPlanTaskPath>, this, _1, _2),
    std::bind(&NovaPathPlanner::handle_action_cancel<ArmPlanTaskPath>, this, _1),
    std::bind(&NovaPathPlanner::handle_action_accepted<ArmPlanTaskPath>, this, _1));

  if (has_target_pose_) {
    publish_target_pose_to_tf2(get_node()->get_clock()->now(), target_pose_);
  }

  joint_server_ = rclcpp_action::create_server<ArmPlanJointPath>(
    get_node(),
    params_.joint_action_name,
    std::bind(&NovaPathPlanner::handle_action_goal<ArmPlanJointPath>, this, _1, _2),
    std::bind(&NovaPathPlanner::handle_action_cancel<ArmPlanJointPath>, this, _1),
    std::bind(&NovaPathPlanner::handle_action_accepted<ArmPlanJointPath>, this, _1));

  RCLCPP_INFO(logger, "Path planner action server created.");
  return controller_interface::CallbackReturn::SUCCESS;
}

controller_interface::CallbackReturn NovaPathPlanner::on_deactivate(const rclcpp_lifecycle::State &)
{
  RCLCPP_INFO(get_node()->get_logger(), "On deactivate");
  if (!is_halted) {
    halt();
    is_halted = true;
  }

  // Signal the action thread to exit its while-loop, then join before
  // touching any members it may be accessing.
  is_path_being_executed_.store(false, std::memory_order_release);
  if (action_thread_ && action_thread_->joinable()) {
    action_thread_->join();
  }

  task_server_.reset();
  joint_server_.reset();
  pending_path_ptr_.set(nullptr);
  active_path_.reset();
  active_path_index_ = 0;
  clear_path_requested_.store(false, std::memory_order_release);
  remaining_path_points_.store(0, std::memory_order_release);
  registered_joint_handles_.clear();

  return controller_interface::CallbackReturn::SUCCESS;
}

controller_interface::CallbackReturn NovaPathPlanner::on_cleanup(const rclcpp_lifecycle::State &)
{
  RCLCPP_INFO(get_node()->get_logger(), "On cleanup");
  if (!reset()) {
    return controller_interface::CallbackReturn::ERROR;
  }
  return controller_interface::CallbackReturn::SUCCESS;
}

controller_interface::CallbackReturn NovaPathPlanner::on_error(const rclcpp_lifecycle::State &)
{
  RCLCPP_INFO(get_node()->get_logger(), "On error");
  if (!reset()) {
    return controller_interface::CallbackReturn::ERROR;
  }
  return controller_interface::CallbackReturn::SUCCESS;
}

bool NovaPathPlanner::reset()
{
  RCLCPP_INFO(get_node()->get_logger(), "Resetting path planner state.");

  is_halted = false;
  task_server_.reset();
  joint_server_.reset();
  pending_path_ptr_.set(nullptr);
  active_path_.reset();
  active_path_index_ = 0;
  registered_joint_handles_.clear();
  current_joint_state_values_.clear();
  action_joint_state_values_.clear();
  ik_solution_.clear();
  max_joint_velocities.clear();
  fk_pose_buffer_.assign(1, Eigen::Isometry3d::Identity());
  kinematics_.reset();
  clear_path_requested_.store(false, std::memory_order_release);
  remaining_path_points_.store(0, std::memory_order_release);
  is_path_being_executed_.store(false, std::memory_order_release);
  target_pose_tf_broadcaster_.reset();
  target_pose_ = Eigen::Isometry3d::Identity();
  has_target_pose_ = false;

  return true;
}

controller_interface::CallbackReturn NovaPathPlanner::on_shutdown(const rclcpp_lifecycle::State &)
{
  return controller_interface::CallbackReturn::SUCCESS;
}

void NovaPathPlanner::halt()
{
  clear_path_execution();
}

void NovaPathPlanner::read_state_pos_values(std::vector<double> & joint_values) const
{
  assert(joint_values.size() == registered_joint_handles_.size());
  for (std::size_t i = 0; i < registered_joint_handles_.size(); ++i) {
    joint_values[i] = registered_joint_handles_[i].state_pos.get().get_value();
  }
}

void NovaPathPlanner::get_state_pos_values_non_rt(std::vector<double> & joint_values) const
{
  assert(joint_values.size() == registered_joint_handles_.size());
  for (std::size_t i = 0; i < registered_joint_handles_.size(); ++i) {
    joint_values[i] = registered_joint_handles_[i].state_pos.get().get_value();
  }
}

void NovaPathPlanner::publish_target_pose_to_tf2(
  const rclcpp::Time & time,
  const Eigen::Isometry3d & pose)
{
  if (!target_pose_tf_broadcaster_) {
    return;
  }

  auto transform_stamped = tf2::eigenToTransform(pose);
  transform_stamped.header.stamp = time;
  transform_stamped.child_frame_id = params_.kinematics_output_target_frame;
  transform_stamped.header.frame_id = params_.base_link_name;

  RCLCPP_INFO_ONCE(
    get_node()->get_logger(),
    "Broadcasting path planner target pose as '%s', child of '%s'.",
    transform_stamped.child_frame_id.c_str(),
    transform_stamped.header.frame_id.c_str());

  target_pose_tf_broadcaster_->sendTransform(transform_stamped);
}

void NovaPathPlanner::execute_action(std::shared_ptr<GoalHandleArmPlanTaskPath> goal_handle)
{
  const auto logger = get_node()->get_logger();
  const auto goal = goal_handle->get_goal();
  auto result = std::make_shared<ArmPlanTaskPath::Result>();
  auto feedback = std::make_shared<ArmPlanTaskPath::Feedback>();

  std::optional<std::string> goal_validation_error = validate_goal(*goal);
  if (goal_validation_error) {
    abort_goal(goal_handle, result, *goal_validation_error);
    return;
  }

  get_state_pos_values_non_rt(action_joint_state_values_);
  std::vector<double> last_joint_pose = action_joint_state_values_;

  Eigen::Isometry3d start = Eigen::Isometry3d::Identity();
  if (!try_get_pose_from_forward_kinematics(last_joint_pose, start)) {
    abort_goal(goal_handle, result,
      "Goal aborted internally because forward kinematics failed for the current joint state.");
    return;
  }

  Eigen::Isometry3d end = Eigen::Isometry3d::Identity();
  Eigen::fromMsg(goal->pose, end);

  feedback->traversing_path = false;
  feedback->progress = 0.0;
  goal_handle->publish_feedback(feedback);

  if (!generate_path(start, end, last_joint_pose, goal->speed)) {
    abort_goal(goal_handle, result, "Goal aborted internally because path generation failed.");
    return;
  }

  if (!wait_for_path_execution(goal_handle, result, feedback)) {
    return;
  }

  result->success = true;
  result->message = "Goal succeeded.";
  goal_handle->succeed(result);
  RCLCPP_INFO(logger, "%s", result->message.c_str());
}

void NovaPathPlanner::execute_action(std::shared_ptr<GoalHandleArmPlanJointPath> goal_handle)
{
  const auto logger = get_node()->get_logger();
  const auto goal = goal_handle->get_goal();
  auto result = std::make_shared<ArmPlanJointPath::Result>();
  auto feedback = std::make_shared<ArmPlanJointPath::Feedback>();
  std::optional<std::string> goal_validation_error = validate_goal(*goal);

  if (goal_validation_error) {
    abort_goal(goal_handle, result, *goal_validation_error);
    return;
  }

  get_state_pos_values_non_rt(action_joint_state_values_);
  const std::vector<double> start = action_joint_state_values_;
  const std::vector<double> end = goal->joints.position;

  feedback->traversing_path = false;
  feedback->progress = 0.0;
  goal_handle->publish_feedback(feedback);

  if (!generate_path(start, end, goal->velocity_scale)) {
    abort_goal(goal_handle, result, "Goal aborted internally because path generation failed.");
    return;
  }

  if (!wait_for_path_execution(goal_handle, result, feedback)) {
    return;
  }

  result->success = true;
  result->message = "Goal succeeded.";
  goal_handle->succeed(result);
  RCLCPP_INFO(logger, "%s", result->message.c_str());
}

double NovaPathPlanner::get_max_joint_time(const std::vector<double> & start, const std::vector<double> & end, const double scale) const
{
  assert(start.size() == end.size() && start.size() == max_joint_velocities.size());
  // smoothstep peaks at 1.5x the average velocity, so scale the duration by the same amount to account for it
  constexpr double smoothstep_peak_to_average = 1.5;
  double max_time = 0.0;
  for (std::size_t i = 0; i < start.size(); ++i) {
    max_time = std::max(
      max_time,
      smoothstep_peak_to_average * std::abs(end[i] - start[i]) / (scale * max_joint_velocities[i]));
  }
  return max_time;
}

bool NovaPathPlanner::try_get_pose_from_forward_kinematics(
  const std::vector<double> & joint_positions,
  Eigen::Isometry3d & result)
{
  if (!kinematics_ || !kinematics_->ee_tree) {
    RCLCPP_ERROR(get_node()->get_logger(), "Forward kinematics tree was not configured.");
    return false;
  }
  if (!vector_is_finite(joint_positions)) {
    RCLCPP_ERROR(get_node()->get_logger(), "Cannot run FK on NaN or Inf joint values.");
    return false;
  }

  kinematics_->ee_tree->position_fk(joint_positions, fk_pose_buffer_);
  if (fk_pose_buffer_.empty()) {
    RCLCPP_ERROR(get_node()->get_logger(), "FK tree returned no poses.");
    return false;
  }

  result = fk_pose_buffer_.front();
  if (!result.matrix().allFinite()) {
    RCLCPP_ERROR(get_node()->get_logger(), "FK returned a pose containing NaN or Inf.");
    return false;
  }

  return true;
}

bool NovaPathPlanner::generate_path(
  const Eigen::Isometry3d & start,
  const Eigen::Isometry3d & end,
  std::vector<double> & last_pushed_pose,
  const double speed)
{
  const auto logger = get_node()->get_logger();

  const Eigen::Isometry3d & handle0 = start;
  const Eigen::Isometry3d handle1 = end;

  const double distance = (end.translation() - start.translation()).norm();
  const double execution_time = distance / speed;
  const double frequency = static_cast<double>(get_update_rate());
  const int pose_count = std::max(2, static_cast<int>(std::floor(execution_time * frequency)) + 1);
  const int pose_count_minus_one = pose_count - 1;

  auto path = std::make_shared<PlannedPath>();
  path->points.reserve(static_cast<std::size_t>(pose_count));

  RCLCPP_INFO(
    logger,
    "Generating %d path points for distance %.6fm and execution time %.6fs.",
    pose_count,
    distance,
    execution_time);

  for (int i = 0; i < pose_count; ++i) {
    const double ik_t = static_cast<double>(i) / static_cast<double>(pose_count_minus_one);
    const Eigen::Isometry3d pose = lerp3(start, handle0, handle1, end, ik_t);

    auto ik_result = kinematics_->ik->get_position_ik(pose, last_pushed_pose, ik_solution_);
    if (!ik_result) {
      RCLCPP_ERROR(
        logger,
        "Failed to find IK solution at t=%f: %s",
        ik_t,
        ik_result.error().format().c_str());
      return false;
    }

    if (ik_solution_.size() != last_pushed_pose.size()) {
      RCLCPP_ERROR(
        logger,
        "IK plugin returned %zu joints, but path planner expects %zu.",
        ik_solution_.size(),
        last_pushed_pose.size());
      return false;
    }

    if (!vector_is_finite(ik_solution_)) {
      RCLCPP_ERROR(logger, "IK plugin returned NaN or Inf joint values.");
      return false;
    }

    const auto collision_result = arm_kinematics::check_path_collision(
      kinematics_->collision_manager,
      last_pushed_pose,
      ik_solution_,
      params_.self_intersection_max_step_size);
    if (!collision_result) {
      RCLCPP_ERROR(
        logger,
        "Failed to check path collision at t=%f: %s",
        ik_t,
        collision_result.error().format().c_str());
      return false;
    }
    if (*collision_result) {
      RCLCPP_ERROR(logger, "IK segment self-intersects at t=%f.", ik_t);
      return false;
    }

    last_pushed_pose = ik_solution_;
    path->points.push_back(ik_solution_);
    std::this_thread::yield();
  }

  target_pose_ = end;
  has_target_pose_ = true;
  publish_target_pose_to_tf2(get_node()->get_clock()->now(), target_pose_);
  total_path_points_ = path->points.size();
  remaining_path_points_.store(path->points.size(), std::memory_order_release);
  pending_path_ptr_.set(std::move(path));
  RCLCPP_INFO(logger, "Finished generating the path.");
  return true;
}

bool NovaPathPlanner::generate_path(
  const std::vector<double> & start,
  const std::vector<double> & end,
  const double velocity_scale)
{
  const auto logger = get_node()->get_logger();

  const double execution_time = get_max_joint_time(start, end, velocity_scale);
  const double frequency = static_cast<double>(get_update_rate());
  const int pose_count = std::max(2, static_cast<int>(std::ceil(execution_time * frequency)) + 1);
  const int pose_count_minus_one = pose_count - 1;

  auto path = std::make_shared<PlannedPath>();
  path->points.reserve(static_cast<std::size_t>(pose_count));

  RCLCPP_INFO(
    logger,
    "Generating %d path points with execution time %.6fs.",
    pose_count,
    execution_time);

  const auto collision_result = arm_kinematics::check_path_collision(
    kinematics_->collision_manager,
    start,
    end,
    params_.self_intersection_max_step_size);
  if (!collision_result) {
    RCLCPP_ERROR(
      logger,
      "Failed to check path collision: %s",
      collision_result.error().format().c_str());
    return false;
  }
  if (*collision_result) {
    RCLCPP_ERROR(logger, "Path self-intersects.");
    return false;
  }

  for (int i = 0; i < pose_count; ++i) {
    const double t = static_cast<double>(i) / static_cast<double>(pose_count_minus_one);
    const double s = 3*t*t - 2*t*t*t;

    std::vector<double> next_point(start.size());
    for (std::size_t j = 0; j < start.size(); ++j) {
      next_point[j] = (1.0 - s)*start[j] + s*end[j];
    }

    if (!vector_is_finite(next_point)) {
      RCLCPP_ERROR(logger, "Somehow interpolated a NaN or Inf joint value at t=%f.", t);
      return false;
    }

    path->points.push_back(next_point);

    std::this_thread::yield();
  }

  total_path_points_ = path->points.size();
  remaining_path_points_.store(path->points.size(), std::memory_order_release);
  pending_path_ptr_.set(std::move(path));
  RCLCPP_INFO(logger, "Finished generating the path.");
  return true;
}


double NovaPathPlanner::get_path_progress() const
{
  if (total_path_points_ == 0) {
    return 1.0;
  }
  const auto remaining = std::min(
    remaining_path_points_.load(std::memory_order_acquire), total_path_points_);
  return 1.0 - static_cast<double>(remaining) / static_cast<double>(total_path_points_);
}

void NovaPathPlanner::clear_path_execution()
{
  pending_path_ptr_.set(nullptr);
  clear_path_requested_.store(true, std::memory_order_release);
  if (remaining_path_points_.load(std::memory_order_acquire) == 0) {
    clear_path_requested_.store(false, std::memory_order_release);
    is_path_being_executed_.store(false, std::memory_order_release);
  }
}

std::optional<std::string> NovaPathPlanner::validate_goal(const ArmPlanTaskPath::Goal & goal)
{
  if (!(goal.speed > 0.0)) {
    return "Goal rejected internally because speed must be > 0, got " + std::to_string(goal.speed);
  }

  const auto & position = goal.pose.position;
  const auto & orientation = goal.pose.orientation;
  if (!vector_is_finite({ 
      position.x, position.y, position.z,
      orientation.x, orientation.y, orientation.z, orientation.w
  })) {
    return "Goal rejected internally because pose contains NaN or Inf.";
  }

  return std::nullopt;
}


std::optional<std::string> NovaPathPlanner::validate_goal(const ArmPlanJointPath::Goal & goal)
{
  if (!(goal.velocity_scale > 0.0 && goal.velocity_scale <= 1.0)) {
    return "Goal rejected internally because velocity_scale must be between 0 and 1, got " +
      std::to_string(goal.velocity_scale);
  }

  if (!vector_is_finite(goal.joints.position)) {
    return "Goal rejected internally because joint_positions contains NaN or Inf.";
  }

  if (goal.joints.position.size() != params_.joint_names.size()) {
    return "Goal rejected internally because joint_positions size must be " +
            std::to_string(params_.joint_names.size()) + ", got " +
            std::to_string(goal.joints.position.size());
  }

  if (goal.joints.name != params_.joint_names) {
    return "Goal rejected internally because joint_names does not match the configured joint names.";
  }

  // check each joints position against its limits
  for (std::size_t i = 0; i < params_.joint_names.size(); ++i) {
    const auto & joint_name = params_.joint_names[i];
    const auto & limits = params_.joint_limits.joint_names_map.at(joint_name);
    const double position = goal.joints.position[i];
    if (position < limits.min_position || position > limits.max_position)
    {
      return "Goal rejected internally because " + joint_name + " position " +
             std::to_string(position) + " is outside its limits [" +
             std::to_string(limits.min_position) + ", " +
             std::to_string(limits.max_position) + "].";
    }
  }

  // check 4bar
  const auto & four_bar = params_.four_bar_limit;
  const double goal_four_bar = goal.joints.position[four_bar_joint_a_idx_] - goal.joints.position[four_bar_joint_b_idx_];
  if (goal_four_bar < four_bar.min_difference || goal_four_bar > four_bar.max_difference) {
    return "Goal rejected internally because the 4bar (" +
           four_bar.joint_a + " - " + four_bar.joint_b + " = " + std::to_string(goal_four_bar) +
           ") is outside its limits [" + std::to_string(four_bar.min_difference) + ", " +
           std::to_string(four_bar.max_difference) + "].";
  }

  return std::nullopt;
}

bool NovaPathPlanner::vector_is_finite(const std::vector<double> & values) const noexcept
{
  return std::all_of(values.begin(), values.end(), [](const double value) {
    return std::isfinite(value);
  });
}

inline Eigen::Vector3d NovaPathPlanner::lerp(const Vector3d & a, const Vector3d & b, const double & t)
{
  return (1.0 - t) * a + t * b;
}

inline Eigen::Vector3d NovaPathPlanner::lerp2(
  const Vector3d & a,
  const Vector3d & b,
  const Vector3d & c,
  const double & t)
{
  return lerp(lerp(a, b, t), lerp(b, c, t), t);
}

inline Eigen::Vector3d NovaPathPlanner::lerp3(
  const Vector3d & a,
  const Vector3d & b,
  const Vector3d & c,
  const Vector3d & d,
  const double & t)
{
  return lerp(lerp2(a, b, c, t), lerp2(b, c, d, t), t);
}

inline Eigen::Quaterniond NovaPathPlanner::slerp(
  const Eigen::Quaterniond & a,
  const Eigen::Quaterniond & b,
  const double & t)
{
  return a.slerp(t, b);
}

inline Eigen::Quaterniond NovaPathPlanner::slerp2(
  const Eigen::Quaterniond & a,
  const Eigen::Quaterniond & b,
  const Eigen::Quaterniond & c,
  const double & t)
{
  return slerp(slerp(a, b, t), slerp(b, c, t), t);
}

inline Eigen::Quaterniond NovaPathPlanner::slerp3(
  const Eigen::Quaterniond & a,
  const Eigen::Quaterniond & b,
  const Eigen::Quaterniond & c,
  const Eigen::Quaterniond & d,
  const double & t)
{
  return slerp(slerp2(a, b, c, t), slerp2(b, c, d, t), t);
}

inline Eigen::Isometry3d NovaPathPlanner::lerp3(
  Eigen::Isometry3d a,
  Eigen::Isometry3d b,
  Eigen::Isometry3d c,
  Eigen::Isometry3d d,
  const double t)
{
  Eigen::Isometry3d transform = Eigen::Isometry3d::Identity();

  transform.translation() = lerp3(
    a.translation(),
    b.translation(),
    c.translation(),
    d.translation(),
    t);

  transform.linear() = slerp3(
    Eigen::Quaterniond(a.linear()),
    Eigen::Quaterniond(b.linear()),
    Eigen::Quaterniond(c.linear()),
    Eigen::Quaterniond(d.linear()),
    t).toRotationMatrix();

  return transform;
}

}  // namespace nova_path_planner

PLUGINLIB_EXPORT_CLASS(
  nova_path_planner::NovaPathPlanner,
  controller_interface::ControllerInterface)
