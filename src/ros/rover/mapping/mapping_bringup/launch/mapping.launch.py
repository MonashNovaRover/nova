'''
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
Monash Nova Rover Team

This launch file is responsible for mapping.
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
NODES:
  - 
  - 
  - 
  - 
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
PACKAGE: 	mapping_bringup
CREATION:	30/11/2026
AUTHOR:     Harry Mills
EDITED:     
EDITED BY:
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
'''

from pathlib import Path

from launch import LaunchDescription
from launch_ros.actions import Node

camera_param_path = Path("/home/nova/nova/src/ros/rover/auto/auto_bringup/camera_params.yaml")
lidar_params = Path("/home/nova/nova/src/ros/rover/auto/auto_bringup/params/lidar.yaml")

def generate_launch_description():
    return LaunchDescription([
        #camera
        Node(
            package='usb_cam',
            executable='usb_cam_node_exe',
            name='mapping_cam',
            output='screen',
            parameters=[camera_param_path]
        )
        # Node(
        #     package='livox_ros_driver2',
        #     executable='livox_ros_driver2_node',
        #     name='livox_lidar_publisher',
        #     output='screen',
        #     parameters=[lidar_params],
        # )
        #fast-livo2
    ])