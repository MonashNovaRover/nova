cmake_minimum_required(VERSION 3.5)
project(nova_interfaces)

# Find dependencies
find_package(ament_cmake REQUIRED)
find_package(std_msgs REQUIRED)
find_package(nav_msgs REQUIRED)
find_package(geometry_msgs REQUIRED)
find_package(sensor_msgs REQUIRED)
find_package(rosidl_default_generators REQUIRED)
find_package(sensor_msgs REQUIRED)

# Include all interfaces
rosidl_generate_interfaces(${PROJECT_NAME}
  # Message definitions
  "msg/ActiveNodeStatus.msg"
  "msg/ArmFkVelocityTargets.msg"
  "msg/Detection2D.msg"
  "msg/Detection2DArray.msg"
  "msg/DriveInfo.msg"
  "msg/DriveInput.msg"
  "msg/DriveInputStamped.msg"
  "msg/LockedStatus.msg"
  "msg/GPSData.msg"
  "msg/RadioStatus.msg"
  "msg/RoverPoseGPS.msg"
  "msg/Status.msg"

  # Service definitions
  "srv/CartographerCommand.srv"
  "srv/GpsOffset.srv"
  "srv/LoadCellPoller.srv"
  "srv/MoveIPCam.srv"
  "srv/RFIDCommand.srv"
  "srv/RGBInput.srv"
  "srv/StopIPCam.srv"
  "srv/ZoomIPCam.srv"

  # Action definitions
  "action/ArmPlanPath.action"
  "action/EndEffector.action"
  "action/URCThroughPoses.action"

  DEPENDENCIES std_msgs geometry_msgs nav_msgs action_msgs sensor_msgs
)

ament_package()