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
import os
import json
import tempfile
from launch_ros.actions import Node
from launch import LaunchDescription
from launch.substitutions import LaunchConfiguration
from launch.actions import DeclareLaunchArgument

camera_param_path = Path("/home/nova/nova/src/ros/rover/auto/auto_bringup/camera_params.yaml")
lidar_params = Path("/home/nova/nova/src/ros/rover/auto/auto_bringup/params/lidar.yaml")


def rewrite_lidar_config_host_ip(config_path, host_ip):
    # Rewrite host_net_info IP fields into a temp JSON and return its path.
    with open(config_path, 'r') as f:
        config = json.load(f)

    try:
        host_info = config['MID360']['host_net_info']
    except KeyError as e:
        raise ValueError(f"Missing expected key in lidar config: {e}")

    for key in ['cmd_data_ip', 'push_msg_ip', 'point_data_ip', 'imu_data_ip']:
        if key in host_info:
            host_info[key] = host_ip

    with tempfile.NamedTemporaryFile(
        mode='w',
        prefix='lidar_config_',
        suffix='.json',
        delete=False,
    ) as tmp:
        json.dump(config, tmp, indent=2)
        tmp.flush()
        return tmp.name

################### user configure parameters for ros2 start ###################
xfer_format   = 0    # 0-Pointcloud2(PointXYZRTL), 1-customized pointcloud format
multi_topic   = 0    # 0-All LiDARs share the same topic, 1-One LiDAR one topic
data_src      = 0    # 0-lidar, others-Invalid data src
publish_freq  = 10.0 # freqency of publish, 5.0, 10.0, 20.0, 50.0, etc.
output_type   = 0
frame_id      = 'livox_frame'
lvx_file_path = '/home/livox/livox_test.lvx'
cmdline_bd_code = 'livox0000000001'

cur_path = os.path.split(os.path.realpath(__file__))[0] + '/'
cur_config_path = cur_path + '../config'
user_config_path = os.path.join(cur_config_path, 'MID360_config.json')
################### user configure parameters for ros2 end #####################

livox_ros2_params = [
    {"xfer_format": xfer_format},
    {"multi_topic": multi_topic},
    {"data_src": data_src},
    {"publish_freq": publish_freq},
    {"output_data_type": output_type},
    {"frame_id": frame_id},
    {"lvx_file_path": lvx_file_path},
    {"user_config_path": user_config_path},
    {"cmdline_input_bd_code": cmdline_bd_code}
]

def generate_launch_description():

    declared_arguments = [
        DeclareLaunchArgument(
            'lidar_host_ip',
            default_value='10.0.0.50',
            description='IP address of the host machine for the LiDAR driver.'
        ),
    ]

    lidar_host_ip = LaunchConfiguration('lidar_host_ip').perform(context)

    livox_driver = Node(
        package='livox_ros_driver2',
        executable='livox_ros_driver2_node',
        name='livox_lidar_publisher',
        output='screen',
        parameters=[lidar_params, {'user_config_path': rewrite_lidar_config_host_ip(user_config_path, lidar_host_ip)}],
    ),

    imu_filter = Node(
        package='imu_filter_madgwick',
        executable='imu_filter_madgwick_node',
        name='imu_filter',
        output='screen',
        parameters=[{
            'use_mag': False,
            'publish_tf': False,
            'world_frame': 'enu',
            'gain': 0.1,
            'zeta': 0.0,
            'publish_debug_topics': False,
        }],
        remappings=[
            ('imu/data_raw', '/livox/imu'),
            ('imu/data', '/livox/imu_filtered'),
        ],
    )

    return LaunchDescription(declared_arguments, [
        Node(
            package='usb_cam',
            executable='usb_cam_node_exe',
            name='mapping_cam',
            output='screen',
            parameters=[camera_param_path]
        ),  
        livox_driver,
        imu_filter
    ])

