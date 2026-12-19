cmake_minimum_required(VERSION 3.8)
project(arm_presets)

find_package(ament_cmake REQUIRED)
find_package(ament_cmake_python REQUIRED)
find_package(sensor_msgs REQUIRED)
find_package(arm_interfaces REQUIRED)

# Add all Python executables to this list
install(PROGRAMS
  arm_presets/preset_manager.py

  DESTINATION lib/${PROJECT_NAME}
)

# Install Python modules
ament_python_install_package(${PROJECT_NAME})

ament_package()
