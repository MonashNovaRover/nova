{
  lib,
  buildRosPackage,
  ament-cmake,
  launch,
  launch-ros,
  pluginlib,
  rviz-imu-plugin,
  imu-transformer,
  usb-cam,
  imu-filter-madgwick,
  fast-livo2,
  fast-calib,
  pcl,
  pcl-ros,
  direct-visual-lidar-calibration,
}:

buildRosPackage rec {
  name = "mapping-bringup";
  buildType = "ament_cmake";

  src = builtins.path rec {
    name = "mapping-bringup-source";
    path = ./.;
    filter = lib.novaSourceFilter [ ] path;
  };

  nativeBuildInputs = [ ament-cmake ];
  propagatedBuildInputs = [
    launch
    launch-ros
  ];

  passthru.workspacePackages = {
    inherit
      pluginlib
      rviz-imu-plugin
      usb-cam
      fast-livo2
      imu-transformer
      fast-calib
      pcl
      imu-filter-madgwick
      pcl-ros
      direct-visual-lidar-calibration;
  };
}
