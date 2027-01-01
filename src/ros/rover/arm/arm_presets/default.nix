{ lib
, buildRosPackage
, ament-cmake
, rclpy
, sensor-msgs
, std-msgs
, python3Packages
, nova-arm-interfaces
}:

buildRosPackage {
  name = "arm-presets";
  buildType = "ament_cmake";

  src = builtins.path rec {
    name = "arm-presets-source";
    path = ./.;
    filter = lib.novaSourceFilter [ ] path;
  };

  nativeBuildInputs = [ ament-cmake ];

  buildInputs = [
    rclpy
    sensor-msgs
    std-msgs
    nova-arm-interfaces
  ];

  propagatedBuildInputs = [
    python3Packages.pyyaml
  ];
}
