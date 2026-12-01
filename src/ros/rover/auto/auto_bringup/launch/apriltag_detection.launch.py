from launch import LaunchDescription # list of things to be launched
from launch_ros.actions import Node # Node() describes a ros node that's going to be launched. Its name and details about it
from ament_index_python.packages import get_package_share_directory # this package gets put into some share folder and this gets the path to that folder to
                                                                    # launch the package no matter where in the filesystem it is.
from pathlib import Path # Just lets you write paths as x/y/z

'''
    To find the parameters for a node launch it then (using aruco_opencv as an example):
        mros2 run aruco_opencv aruco_tracker_autostart
        package name -^         ^- node name

        mros2 node list                          # find the node's name
        mros2 param list /aruco_tracker          # every parameter it declares
        mros2 param describe /aruco_tracker marker_size   # for any parameter: type, description, range
        mros2 param get /aruco_tracker marker_size        # current value
        mros2 param dump /aruco_tracker          # whole config as YAML
'''

def generate_launch_description():
    camera_param_path = Path("/home/nova/nova/src/ros/rover/auto/auto_bringup/camera_params.yaml") # location of the config file to put into the usb_cam node
    apriltag_param_path = Path("/home/nova/nova/src/ros/rover/auto/auto_bringup/params/apriltag_ros.yaml") # location of the config file to put into the apriltag_ros node

    return LaunchDescription([
        Node(
            package='usb_cam', # using usb_cam because v4l2_camera is not available? I think this package does the same thing as v4l2_camera
                               # btw I know this is the same as the camera.launch.py file I just included this in this node to practice
            executable='usb_cam_node_exe',
            name='loc_camera',
            # namespace='camera', # Straight from Claude: namespace (on the camera node) prefixes names and topics, 
                                # so camera plus the topic image_raw becomes /camera/image_raw. 
                                # That's how the tracker's cam_base_topic: camera/image_raw finds the camera's output.
            parameters=[camera_param_path],

        ),
        Node(
            package='apriltag_ros',
            executable='apriltag_node',
            name='apriltag_detection',
            parameters=[apriltag_param_path],
            remappings=[
                ('image_rect', '/image_rect'),
                ('camera_info', '/camera_info')
            ]
        ),
        Node(
            package='image_proc',
            executable='rectify_node',
            name='rectify_node',
            remappings=[
                ('image', '/image_raw'),
                ('camera_info', '/camera_info'),
                ('image_rect', '/image_rect')
            ]
        )
    ])
'''
        To be included:
        
        Node(
            package='apriltag_localisation'
            executable='apriltag_detection'
            name='apriltag_detection'
        ),
        Node(
            package='apriltag_localisation',
            executable='pose_estimation'
            name='pose_estimation'
            parameters=[]       # This should take the input from the other node somehow? Maybe through the topic?
                                # Unsure if we should combine these two nodes
        )
        '''

'''
    To check if things are being published to a topic:
        mros2 topic list
        mros2 topic hz topic name

    Questions:
    - how do we set what topic a node publishes to? -> usb_cam goes to /image_raw but there isn't a parameter to change it

    Todo:
    - Actually make a node ._.
'''