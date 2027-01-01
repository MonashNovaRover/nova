#!/usr/bin/env python

"""Record named arm joint presets and send the arm back to them (#1236).

Keeps the latest j1-j6 positions from /arm/joint_states and saves them as
named presets in a YAML file when /arm/presets/record is called.
/arm/presets/go sends a saved one to the planner.
"""

import os
from datetime import datetime

import yaml

import rclpy
from rclpy.action import ActionClient
from rclpy.node import Node
from sensor_msgs.msg import JointState
from std_msgs.msg import String
from arm_interfaces.action import ArmPlanJointPath
from arm_interfaces.srv import ListPresets, StringTrigger

# Messages can list joints in any order, so we look them up by name
# and always store them as [j1..j6]
ARM_JOINTS = ["j1", "j2", "j3", "j4", "j5", "j6"]

# Don't record a pose older than this (seconds), the arm driver might be dead
MAX_AGE_S = 1.0


class PresetManager(Node):
    def __init__(self):
        super().__init__("preset_manager")

        # Save into the repo, the installed package is read-only
        default_file = os.path.expanduser(
            "~/nova/src/ros/rover/arm/arm_presets/presets.yaml")
        self.declare_parameter("presets_file", default_file)
        self.presets_file = self.get_parameter("presets_file").value

        # "mock" or "real", saved with each preset so we know where it came from
        self.declare_parameter("source", "real")
        self.source = self.get_parameter("source").value

        # How fast go moves the arm, as a fraction of its top speed.
        # Has to be above 0 and at most 1, or the planner says no
        self.declare_parameter("velocity_scale", 0.5)
        self.velocity_scale = self.get_parameter("velocity_scale").value

        # Newest arm reading, None until the first good message
        self.latest_positions = None
        self.latest_time = None

        self.create_subscription(
            JointState, "/arm/joint_states", self.on_joint_states, 10)

        # Needs presets_file, so this has to come after the parameters
        self.load_presets()

        self.create_service(StringTrigger, "/arm/presets/record", self.on_record)

        # The list rarely changes, so the GUI asks for it instead of us
        # publishing the same names over and over
        self.create_service(ListPresets, "/arm/presets/list", self.on_list)

        # Go only says if the goal was sent, status says how the move went
        self.planner = ActionClient(self, ArmPlanJointPath, "/arm/plan_joint_path")
        self.status_pub = self.create_publisher(String, "/arm/presets/status", 10)
        self.create_service(StringTrigger, "/arm/presets/go", self.on_go)

    def on_joint_states(self, msg):
        # Two nodes publish on this topic: the arm (j1-j6) and the end effector
        # (2 gripper joints). We only want the arm one, so skip anything that
        # doesn't have all six joints, otherwise the lookup below raises KeyError
        if len(msg.position) != len(msg.name):
            return
        if not all(j in msg.name for j in ARM_JOINTS):
            return

        position_by_joint = dict(zip(msg.name, msg.position))
        self.latest_positions = [position_by_joint[j] for j in ARM_JOINTS]

        # Node clock, so it still works with sim time
        self.latest_time = self.get_clock().now()

    def on_record(self, request, response):
        # Every check below refuses with success=False. A bad preset would
        # later get sent to the planner as a goal, so better to refuse here
        name = request.value.strip()
        if not name:
            response.success = False
            response.message = "Preset name is empty"
            return response

        # Don't silently overwrite an existing preset
        if name in self.presets:
            response.success = False
            response.message = f"Preset '{name}' already exists"
            return response

        if self.latest_positions is None:
            response.success = False
            response.message = "No data (j1-j6) received yet"
            return response

        age = (self.get_clock().now() - self.latest_time).nanoseconds / 1e9
        if age > MAX_AGE_S:
            response.success = False
            response.message = f"Joint data is {age:.1f}s old (max {MAX_AGE_S}s)"
            return response

        self.presets[name] = {
            "joints": list(ARM_JOINTS),
            "positions": list(self.latest_positions),
            "recorded": datetime.now().isoformat(timespec="seconds"),
            "source": self.source,
        }

        # If saving fails, undo the add so memory and the file never disagree
        try:
            self.save_presets()
        except OSError as e:
            del self.presets[name]
            response.success = False
            response.message = f"Could not save presets file: {e}"
            return response

        response.success = True
        response.message = f"Recorded preset '{name}'"
        return response

    def load_presets(self):
        # Without a file path we wouldn't know where to save, so fail early
        if not self.presets_file:
            raise RuntimeError("presets_file parameter is not set")

        # No file yet is normal on the first run
        if not os.path.exists(self.presets_file):
            self.presets = {}
            self.get_logger().info(
                f"No presets file at {self.presets_file}, starting empty")
            return

        # Broken YAML raises on purpose: crashing at startup is better than
        # overwriting a file we couldn't read. An empty file loads as None.
        with open(self.presets_file) as f:
            self.presets = yaml.safe_load(f) or {}

        self.get_logger().info(
            f"Loaded {len(self.presets)} presets from {self.presets_file}")

    def save_presets(self):
        # Write to a .tmp file and swap it in with os.replace (atomic), so a
        # crash mid-write can't leave presets.yaml empty or half written
        tmp_path = self.presets_file + ".tmp"
        with open(tmp_path, "w") as f:
            yaml.safe_dump(self.presets, f, sort_keys=False)
        os.replace(tmp_path, self.presets_file)

    def on_list(self, request, response):
        # Read from memory, which always matches the file (see on_record)
        response.names = list(self.presets.keys())
        return response

    def on_go(self, request, response):
        name = request.value.strip()
        if name not in self.presets:
            response.success = False
            response.message = f"No preset called '{name}'"
            return response

        # The planner only runs while teleop is in Path Planning mode
        if not self.planner.server_is_ready():
            response.success = False
            response.message = "Planner not ready, switch to Path Planning mode first"
            return response

        preset = self.presets[name]
        goal = ArmPlanJointPath.Goal()
        goal.joints.name = preset["joints"]
        goal.joints.position = preset["positions"]
        goal.velocity_scale = self.velocity_scale

        # Don't wait for the planner here, it would freeze the node.
        # on_goal_reply runs when it answers
        def when_answered(future):
            self.on_goal_reply(name, future)

        answer_future = self.planner.send_goal_async(goal)
        answer_future.add_done_callback(when_answered)

        response.success = True
        response.message = f"Sent '{name}' to the planner"
        return response

    def on_goal_reply(self, name, future):
        # Did the planner take the goal?
        goal_handle = future.result()
        if not goal_handle.accepted:
            self.publish_status(
                f"Planner said no to '{name}', the arm might still be moving")
            return

        self.publish_status(f"Moving to '{name}'")

        # on_goal_result runs when the move is over
        def when_done(future):
            self.on_goal_result(name, future)

        result_future = goal_handle.get_result_async()
        result_future.add_done_callback(when_done)

    def on_goal_result(self, name, future):
        # Did the arm get there? Joint limit and collision problems end up here too
        result = future.result().result
        if result.success:
            self.publish_status(f"Reached '{name}'")
        else:
            self.publish_status(f"Could not reach '{name}': {result.message}")

    def publish_status(self, text):
        self.get_logger().info(text)

        msg = String()
        msg.data = text
        self.status_pub.publish(msg)


def main(args=None):
    rclpy.init(args=args)
    node = PresetManager()

    # Ctrl+C raises KeyboardInterrupt in spin(). try_shutdown skips the
    # shutdown if Ctrl+C already did it
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()


if __name__ == "__main__":
    main()
