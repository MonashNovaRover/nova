from launch import LaunchDescription
from pathlib import Path

from launch_ros.actions import Node

tf2_params = Path("/home/nova/nova/src/ros/rover/auto/apriltag_localiser/tags.yaml")

def generate_launch_description():
    return LaunchDescription([
        Node(
            package='apriltag_localiser',
            executable='transform_publisher',
            name='transform_publisher',
            output='screen',
        ),
        Node(
            package='tf2_ros',
            executable='static_transform_publisher',
            name='static_transform_publisher',
            output='screen',
            parameters=[tf2_params],
        )
    ])