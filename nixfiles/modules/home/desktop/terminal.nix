{ config, pkgs, lib, ... }:

let
  cfg = config.nova.desktop;
in
{
  config = lib.mkIf cfg.enable {
    home.packages = with pkgs; [ ptyxis ];

    programs.foot = {
      enable = true;
      server.enable = true;
    };
  };
}
