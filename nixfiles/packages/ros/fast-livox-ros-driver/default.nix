{
  lib,
  buildRosPackage,
  fetchgit,
  ament-cmake,
  rclcpp,
  rclcpp-components,
  rcl-interfaces,
  sensor-msgs,
  ament-index-python,
  launch,
  launch-ros,
  livox-sdk2,
}:

buildRosPackage {
  pname = "fast-livox-ros-driver";
  version = "1.2.0";

  src = fetchgit {
    name = "fast-livox-ros-driver-source";
    url = "https://github.com/zz990099/fast_livox_ros_driver";
    rev = "1194a5fbd5867d4b48c67d6cc5f03c7434bad64a";
    hash = "sha256-lD5WNaTTJ3TgztuzYunW8BpG3XnDeQavTlpxoWGFX9U=";
  };

  buildType = "ament_cmake";

  nativeBuildInputs = [
    ament-cmake
  ];

  buildInputs = [
    livox-sdk2
  ];

  propagatedBuildInputs = [
    rclcpp
    rclcpp-components
    rcl-interfaces
    sensor-msgs
    ament-index-python
    launch
    launch-ros
  ];

  cmakeFlags = [
    "-DLIVOX_LIDAR_SDK_LIBRARY=${livox-sdk2}/lib/liblivox_lidar_sdk_shared.so"
    "-DLIVOX_LIDAR_SDK_INCLUDE_DIR=${livox-sdk2}/include"
    "-DBUILD_TESTING=OFF"
  ];
}
