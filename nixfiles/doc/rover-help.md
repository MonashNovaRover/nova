=========================
RUNNING THE ROVER
=========================

# Connecting
Type 'jetson' to SSH into the rover (via ethernet or base station).
If you're on the makerspace wifi, you'll need to use 'J1', 'J2', 'J3', or 'N1' instead (case sensitive). If these aliases don't work, the full commands are listed below.

J1: ssh nvidia@10.0.2.21
J2: ssh nvidia@10.0.2.22
J3: ssh nvidia@10.0.2.23

N1: ssh nova@10.0.2.11
N2: ssh nova@10.0.2.12
N3: ssh nova@10.0.2.13

Radios (Jetson): ssh nvidia@10.0.0.10
Radios (Orin SSD1): ssh nova@10.0.0.11
Radios (Orin SSD2): ssh nova@10.0.0.12

The orin SSDs have printed labels on them with their IP address.

---------------------------

# Drive
Launch this on the jetson.
Try the `launch-drive` alias, otherwise use the command below.
~/Builds/master/bin/ros2 launch drive_bringup drive.launch.py

## Drive Teleop
Launch this on the metabox (base station).
Try the `launch-teleop` or `launch-teleop-drive` alias, otherwise use the command below.
~/Builds/master/bin/ros2 launch teleop_drive_joy teleop.launch.py

---------------------------

# GUI
Launch the following on the metabox.

```
~/Builds/master/launch/run-gui
```

Alternatively, in two seperate terminals run:
```
gui-serve
gui-rosbridge
```

Open the link gui-serve prints.

---------------------------

# Arm
Launch this on the jetson.
Try the `launch-arm` alias, otherwise use the command below.
~/Builds/master/bin/ros2 launch arm_bringup control.launch.py

## Arm Teleop
Launch this on the metabox (base station).
Try the `launch-teleop-arm` alias, otherwise use the command below.
~/Builds/master/bin/ros2 launch teleop_arm teleop.launch.py


# C&E
Launch this on the jetson.
Try the `launch-ec` alias, otherwise use the command below.
~/Builds/master/bin/ros2 launch nova_bringup ec_rover.launch.py

## C&E Teleop
Launch this on the metabox (base station).
Try the `launch-teleop-ec` alias, otherwise use the command below.
~/Builds/master/bin/ros2 launch teleop_ec teleop.launch.py


# Science (ARC)
Launch this on the jetson.
Try the `launch-science-arc` alias, otherwise use the command below.
~/Builds/master/bin/ros2 launch science_bringup arc.launch.py

## Science Teleop
Launch this on the metabox (base station).
Try the `launch-teleop-science` alias, otherwise use the command below.
~/Builds/master/bin/ros2 launch teleop_science teleop.launch.py


# Science (URC)
Launch this on the jetson.
Try the `launch-science-urc` alias, otherwise use the command below.
~/Builds/master/bin/ros2 launch science_bringup urc_old.launch.py

# Base (needed for science urc and any old code)
Launch this on the metabox.
Try the `launch-base` alias, otherwise use the command below.
~/Builds/master/bin/ros2 launch nova_bringup base.launch.py


---------------------------

# Cameras
Launch this on the jetson
Replace '?' with either 'arm', 'ec', 'science-arc' or 'science-urc'.
launch-cameras payload:=?

if that doesn't work try:
cameras-legacy payload:=?

# Reolink Camera
First, run the command below.
nix-shell -p mpv

Use the 'reolink-low' alias to run the camera in low quality, low latency mode. Otherwise, try the command below.
mpv --rtsp-transport=udp --no-cache --untimed --video-sync=display-resample --deinterlace=no --profile=low-latency --demuxer-max-bytes=512K --demuxer-max-back-bytes=512K rtsp://admin:***REMOVED***@10.0.1.100:554/h264Preview_01_sub

Use the 'reolink-high' alias to run the camera in high quality, high latency mode. Otherwise, try the command below.
mpv --rtsp-transport=udp --no-cache --untimed --video-sync=display-resample --deinterlace=no --profile=low-latency --demuxer-max-bytes=1M --demuxer-max-back-bytes=1M rtsp://admin:***REMOVED***@10.0.1.100:554/h264Preview_01_main

Access the camera at the web address below, using the password used for the workshop computers.
http://10.0.1.100

---------------------------

# LEDs
leds-red: cansend can0 095#0100
leds-green: cansend can0 095#0200
leds-blue: cansend can0 095#0300
leds-pink: cansend can0 096#
leds-100 = "cansend can0 091#8000";
leds-75 = "cansend can0 091#6000";
leds-50 = "cansend can0 091#4000";
leds-off: cansend can0 091#0000

---------------------------

# Zero Pivots
Type 'zero-pivots' and follow the prompts. Use 'list-blcmds' if you're looking for the ID of a specific BLCMD.

# Zero Arm
Type 'zero-arm' and follow the prompts.

---------------------------

# Nix
nix-enable: sudo systemctl enable nix-daemon.service
nix-start: sudo systemctl start nix-daemon.service

---------------------------

# Tile Server (For GUI Cartography Page)

Put the .mbtiles in ~/maps. Then run:
`tileserver`

---------------------------

# Tracing CAN bus

## Using can sleuth

examples: `can_sleuth taipan` `can_sleuth drive` `can_sleuth ec25_26` (excavation & construction QCMD)

Run it without specifying a payload to see usage instructions.

You can also run it from a build:

`~/Builds/master/bin/can_sleuth`

If you do `can_sleuth -e taipan` it will emulate the payload
and send fake telemetry messages. You probably only want this
on vcan. (The QCMD sends no telemetry, so `-e ec25_26` only shows
what each motor would be doing.)

## Using can viewer:

`can_viewer can0`

or `~/Builds/master/bin/can_viewer -i socketcan -c can0`


---------------------------

# Launch Scripts [WIP]

There are WIP launch scripts under nixfiles/modules/home/macros/launch which when the system is built can be run by calling them from the build/launch directory
e.g for master, to list them:
ls ~/Builds/master/launch
e.g to run drive:
~/Builds/master/launch/run-drive
