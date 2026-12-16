{ pkgs }:

with pkgs;

{
  nova-arm-bringup = callPackage ./arm_bringup { };
  nova-arm-interfaces = callPackage ./arm_interfaces { };
  nova-auto-typing = callPackage ./auto_typing { };
  nova-teleop-arm = callPackage ./teleop_arm { };
  teleop-turtle = callPackage ./teleop_turtle { };
}
// import ./arm_kinematics { inherit pkgs; }
// import ./arm_controllers { inherit pkgs; }
// import ./arm_controllers_old { inherit pkgs; }
// import ./arm_control_modes { inherit pkgs; }
