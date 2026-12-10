
'''
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
Monash Nova Rover Team

This launch file is responsible for mapping.
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
NODES:
  - mapping_cam
  - livox_lidar_publisher
  - imu_filter
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
PACKAGE:     mapping_bringup
CREATION:    30/11/2026
AUTHOR:      Harry Mills
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
'''

from pathlib import Path

from ament_index_python.packages import get_package_share_directory
from launch import LaunchDescription
from launch_ros.actions import Node

def generate_launch_description():

    # Configuration paths
    # config_path = Path(get_package_share_directory('mapping_bringup')) / 'config'
    config_path = Path('/home/nova/nova/src/ros/rover/mapping/mapping_bringup/config')

    camera_param_path = config_path / 'camera.yaml'
    lidar_param_path = config_path / 'lidar.yaml'
    imu_filter_param_path = config_path / 'imu_filter.yaml'

    # Camera node - responsible for streaming camera data
    camera_node = Node(
        package='usb_cam',
        executable='usb_cam_node_exe',
        name='mapping_cam',
        output='screen',
        parameters=[str(camera_param_path)]
    )

    livox_driver = Node(
        package='livox_ros_driver2',
        executable='livox_ros_driver2_node',
        name='livox_lidar_publisher', #this must match the name at the top of ../config/lidar.yaml
        output='screen',
        parameters=[str(lidar_param_path)]
    )

    imu_filter = Node(
                package='imu_filter_madgwick',
                executable='imu_filter_madgwick_node',
                name='imu_filter',
                output='screen',
                parameters=[str(imu_filter_param_path)],
                remappings=[('imu/data_raw', 'livox/imu')]
            )

    return LaunchDescription([
        camera_node,
        livox_driver,
        imu_filter
    ])
