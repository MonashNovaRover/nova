{ pkgs }:

with pkgs;

{
  nova-mapping-bringup = callPackage ./mapping_bringup { };
}