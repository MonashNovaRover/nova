#!/usr/bin/python3
"""
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
Monash Nova Rover Team

Implement control of our Reolink camera with ONVIF
  and ROS.
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
NODE: reolink
TOPICS: None
SERVICES:
  - /electronics/ip_cam/move  [MoveIPCam]
  - /electronics/ip_cam/zoom  [ZoomIPCam]
  - /electronics/ip_cam/stop  [StopIPCam]
ACTIONS: None
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
PACKAGE: 	electronics
AUTHOR(S):	Tharuke Jayasinghe
CREATION:	13/12/2026
EDITED:		22/12/2026
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
"""
from pathlib import Path
import rclpy
from python_control2 import PythonControl
from python_control2.hardware_interfaces import IPCameraHardware
from python_control2.controllers import IPCameraController
from rclpy.node import Node


def main():
    rclpy.init()

    node = Node("reolink")

    # Get password
    password_file_path: Path = Path.joinpath(Path.home(), "nova", "nixfiles", "secrets", "reolink-password.txt")

    with open(password_file_path, "r") as password_file:
        password = password_file.read().strip()

    PythonControl(node, update_rate=5) \
        .with_controller("controller", IPCameraController,
                         hardware_name="reolink_e1") \
        .with_hardware("reolink_e1", IPCameraHardware,
                       ip="10.0.1.100",
                       port=80,
                       username="admin",
                       password=password
                       ) \
        .with_event_collection() \
        .spin()

    # Clean up
    node.destroy_node()
    rclpy.shutdown()


if __name__ == '__main__':
    main()
