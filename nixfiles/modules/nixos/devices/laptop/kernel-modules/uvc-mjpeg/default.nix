{ config, lib, ... }:
let
  cfg = config.devices.laptop;
  linux7 = lib.versionAtLeast config.boot.kernelPackages.kernel.version "7.0";
  uvcvideoModule =
    config.boot.kernelPackages.callPackage ./uvcvideo-module.nix {
      kernel = config.boot.kernelPackages.kernel;
    };
in
{
  config = lib.mkIf (cfg.enable && linux7) {
    boot = {
      extraModulePackages = [
        uvcvideoModule
      ];

      # Set to 1 bpp
      extraModprobeConfig = ''
        options uvcvideo mjpeg_bpp=1024
      '';
    };
  };
}

