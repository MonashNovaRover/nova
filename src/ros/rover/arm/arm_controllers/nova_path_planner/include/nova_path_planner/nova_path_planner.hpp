/*
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
Monash Nova Rover Team

A ros2_control controller for Banksia's robotic
  arm payload, which generates joint-space paths
  between two virtual target end effector poses.
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
CONTROLLER: nova_path_planner/NovaPathPlanner
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
PACKAGE:  nova_path_planner
AUTHOR:   Bailey Chessum
EDITED:   21/04/2026
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
*/

#ifndef NOVA_PATH_PLANNER__NOVA_PATH_PLANNER_HPP_
#define NOVA_PATH_PLANNER__NOVA_PATH_PLANNER_HPP_

#include <atomic>
#include <chrono>
#include <memory>
#include <optional>
#include <string>
#include <thread>
#include <vector>

#include <Eigen/Geometry>

#include "controller_interface/controller_interface.hpp"
#include "hardware_interface/handle.hpp"
#include "rclcpp/rclcpp.hpp"
#include "rclcpp_action/rclcpp_action.hpp"
#include "rclcpp_lifecycle/state.hpp"
#include "realtime_tools/realtime_box.hpp"
#include "tf2_ros/transform_broadcaster.h"

#include "arm_kinematics/collision/collision_manager.hpp"
#include "arm_kinematics/forward/forward_kinematics_plugin.hpp"
#include "arm_kinematics/inverse/inverse_kinematics_plugin.hpp"
#include "arm_kinematics/plugin_loader.hpp"
#include "arm_kinematics/utilities/aliases.hpp"
#include "arm_interfaces/action/arm_plan_task_path.hpp"
#include "arm_interfaces/action/arm_plan_joint_path.hpp"
#include "visibility_control.h"

// To test in development, run from the root nova_path_planner dir:
// generate_parameter_library_cpp include/nova_path_planner/nova_path_planner_parameters.hpp src/nova_path_planner_parameter.yaml
#include "nova_path_planner_parameters.hpp"

namespace nova_path_planner
{
class NovaPathPlanner : public controller_interface::ControllerInterface
{
public:
  using ArmPlanTaskPath = arm_interfaces::action::ArmPlanTaskPath;
  using ArmPlanJointPath = arm_interfaces::action::ArmPlanJointPath;
  using GoalHandleArmPlanTaskPath = rclcpp_action::ServerGoalHandle<ArmPlanTaskPath>;
  using GoalHandleArmPlanJointPath = rclcpp_action::ServerGoalHandle<ArmPlanJointPath>;
  using Vector3d = Eigen::Vector3d;

  NovaPathPlanner();

  controller_interface::InterfaceConfiguration command_interface_configuration() const override;

  controller_interface::InterfaceConfiguration state_interface_configuration() const override;

  controller_interface::return_type update(
    const rclcpp::Time & time,
    const rclcpp::Duration & period) override;

  controller_interface::CallbackReturn on_init() override;

  controller_interface::CallbackReturn on_configure(
    const rclcpp_lifecycle::State & previous_state) override;

  controller_interface::CallbackReturn on_activate(
    const rclcpp_lifecycle::State & previous_state) override;

  controller_interface::CallbackReturn on_deactivate(
    const rclcpp_lifecycle::State & previous_state) override;

  controller_interface::CallbackReturn on_cleanup(
    const rclcpp_lifecycle::State & previous_state) override;

  controller_interface::CallbackReturn on_error(
    const rclcpp_lifecycle::State & previous_state) override;

  controller_interface::CallbackReturn on_shutdown(
    const rclcpp_lifecycle::State & previous_state) override;

protected:
  struct JointHandle
  {
    std::string name;
    std::reference_wrapper<const hardware_interface::LoanedStateInterface> state_pos;
    std::reference_wrapper<hardware_interface::LoanedCommandInterface> command;
  };

  struct Kinematics
  {
    arm_kinematics::PluginLoader loader;
    arm_kinematics::ForwardKinematicsPlugin::SharedPtr fk;
    arm_kinematics::InverseKinematicsPlugin::SharedPtr ik;
    arm_kinematics::CollisionManager collision_manager;
    arm_kinematics::ForwardKinematicsPlugin::Tree::SharedPtr ee_tree;
  };

  struct PlannedPath
  {
    std::vector<std::vector<double>> points{};
  };

  controller_interface::CallbackReturn configure_joints();

  void read_state_pos_values(std::vector<double> & joint_values) const;

  void get_state_pos_values_non_rt(std::vector<double> & joint_values) const;

  void publish_target_pose_to_tf2(
    const rclcpp::Time & time,
    const Eigen::Isometry3d & pose);

  bool reset();

  void halt();

  template<typename ActionT>
  rclcpp_action::GoalResponse handle_action_goal(
    const rclcpp_action::GoalUUID &,
    std::shared_ptr<const typename ActionT::Goal>)
  {
    const auto logger = get_node()->get_logger();

    bool expected = false;
    if (!is_path_being_executed_.compare_exchange_strong(expected, true)) {
      RCLCPP_ERROR(logger, "Goal rejected because a path is already being executed.");
      return rclcpp_action::GoalResponse::REJECT;
    }

    RCLCPP_INFO(logger, "Received and accepted goal request.");
    return rclcpp_action::GoalResponse::ACCEPT_AND_EXECUTE;
  }

  template<typename ActionT>
  void handle_action_accepted(
    const std::shared_ptr<rclcpp_action::ServerGoalHandle<ActionT>> & goal_handle)
  {
    RCLCPP_INFO(get_node()->get_logger(), "Spinning up new thread to handle the action.");
    if (action_thread_ && action_thread_->joinable()) {
      action_thread_->join();
    }
    action_thread_.emplace([this, goal_handle] { execute_action(goal_handle); });
  }

  template<typename ActionT>
  rclcpp_action::CancelResponse handle_action_cancel(
    const std::shared_ptr<rclcpp_action::ServerGoalHandle<ActionT>> &)
  {
    RCLCPP_INFO(get_node()->get_logger(), "Received request to cancel goal.");
    return rclcpp_action::CancelResponse::ACCEPT;
  }

  template<typename GoalHandleT, typename ResultT>
  void abort_goal(
    const std::shared_ptr<GoalHandleT> & goal_handle,
    const std::shared_ptr<ResultT> & result,
    const std::string & message)
  {
    clear_path_execution();
    result->success = false;
    result->message = message;
    goal_handle->abort(result);
    RCLCPP_ERROR(get_node()->get_logger(), "%s", result->message.c_str());
  }

  void execute_action(std::shared_ptr<GoalHandleArmPlanTaskPath> goal_handle);
  void execute_action(std::shared_ptr<GoalHandleArmPlanJointPath> goal_handle);
  
  double get_max_joint_time(
    const std::vector<double> & start,
    const std::vector<double> & end,
    const double scale) const;

  bool try_get_pose_from_forward_kinematics(
    const std::vector<double> & joint_positions,
    Eigen::Isometry3d & result);

  bool generate_path(
    const Eigen::Isometry3d & start,
    const Eigen::Isometry3d & end,
    std::vector<double> & last_pushed_pose,
    double speed);

  bool generate_path(
    const std::vector<double> & start,
    const std::vector<double> & end,
    double velocity_scale);

  template<typename GoalHandleT, typename ResultT, typename FeedbackT>
  bool wait_for_path_execution(
    const std::shared_ptr<GoalHandleT> & goal_handle,
    const std::shared_ptr<ResultT> & result,
    const std::shared_ptr<FeedbackT> & feedback)
  {
    const auto logger = get_node()->get_logger();
    constexpr auto feedback_period = std::chrono::milliseconds(100);
    auto last_feedback_time = std::chrono::steady_clock::now();

    feedback->traversing_path = true;
    feedback->progress = 0.0;
    goal_handle->publish_feedback(feedback);

    while (is_path_being_executed_.load(std::memory_order_acquire)) {
      if (goal_handle->is_canceling()) {
        clear_path_execution();
        result->success = false;
        result->message = "Goal canceled.";
        goal_handle->canceled(result);
        RCLCPP_INFO(logger, "%s", result->message.c_str());
        return false;
      }

      if (!rclcpp::ok()) {
        clear_path_execution();
        return false;
      }

      const auto now = std::chrono::steady_clock::now();
      if (now - last_feedback_time >= feedback_period) {
        last_feedback_time = now;
        feedback->progress = get_path_progress();
        goal_handle->publish_feedback(feedback);
      }

      std::this_thread::yield();
    }

    clear_path_execution();
    feedback->progress = 1.0;
    goal_handle->publish_feedback(feedback);
    return true;
  }

  double get_path_progress() const;

  void clear_path_execution();

  std::optional<std::string> validate_goal(const ArmPlanJointPath::Goal & goal);
  std::optional<std::string> validate_goal(const ArmPlanTaskPath::Goal & goal);

  [[nodiscard]] bool vector_is_finite(const std::vector<double> & values) const noexcept;

  static Vector3d lerp(const Vector3d & a, const Vector3d & b, const double & t);
  static Vector3d lerp2(const Vector3d & a, const Vector3d & b, const Vector3d & c, const double & t);
  static Vector3d lerp3(
    const Vector3d & a,
    const Vector3d & b,
    const Vector3d & c,
    const Vector3d & d,
    const double & t);

  static Eigen::Quaterniond slerp(
    const Eigen::Quaterniond & a,
    const Eigen::Quaterniond & b,
    const double & t);
  static Eigen::Quaterniond slerp2(
    const Eigen::Quaterniond & a,
    const Eigen::Quaterniond & b,
    const Eigen::Quaterniond & c,
    const double & t);
  static Eigen::Quaterniond slerp3(
    const Eigen::Quaterniond & a,
    const Eigen::Quaterniond & b,
    const Eigen::Quaterniond & c,
    const Eigen::Quaterniond & d,
    const double & t);

  static Eigen::Isometry3d lerp3(
    Eigen::Isometry3d a,
    Eigen::Isometry3d b,
    Eigen::Isometry3d c,
    Eigen::Isometry3d d,
    double t);

  std::size_t four_bar_joint_a_idx_{0};
  std::size_t four_bar_joint_b_idx_{0};

  std::vector<JointHandle> registered_joint_handles_{};

  std::shared_ptr<ParamListener> param_listener_{};
  Params params_;

  rclcpp_action::Server<ArmPlanTaskPath>::SharedPtr task_server_{};
  rclcpp_action::Server<ArmPlanJointPath>::SharedPtr joint_server_{};
  realtime_tools::RealtimeBox<std::shared_ptr<const PlannedPath>> pending_path_ptr_{nullptr};
  std::shared_ptr<const PlannedPath> active_path_{};
  std::size_t active_path_index_{0};
  std::atomic<bool> clear_path_requested_{false};
  std::atomic<std::size_t> remaining_path_points_{0};
  std::size_t total_path_points_{0};
  std::atomic<bool> is_path_being_executed_{false};
  std::optional<std::thread> action_thread_{};
  std::shared_ptr<tf2_ros::TransformBroadcaster> target_pose_tf_broadcaster_{};
  std::vector<double> max_joint_velocities;
  Eigen::Isometry3d target_pose_ = Eigen::Isometry3d::Identity();
  bool has_target_pose_ = false;

  std::optional<Kinematics> kinematics_{};
  arm_kinematics::Isometry3dVector fk_pose_buffer_{
    1,
    Eigen::Isometry3d::Identity()};
  std::vector<double> current_joint_state_values_{};
  std::vector<double> action_joint_state_values_{};
  std::vector<double> ik_solution_{};

  bool is_halted = false;
};
}  // namespace nova_path_planner

#endif  // NOVA_PATH_PLANNER__NOVA_PATH_PLANNER_HPP_
