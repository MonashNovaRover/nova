# CAN sleuth

A general purpose low level simulator/sniffer for devices (particularly CAN)
that allows their state to be presented is a readable/useful manner.

The source is `can_sleuth/main.py`, but it needs `jcan` and `pyside6`, so on NixOS
build it with Nix rather than running it directly. From the nova workspace shell, run
`can_sleuth`.

To build and run just can_sleuth instead of the whole workspace:
```
nova-build -A pkgs.python3Packages.nova-can-sleuth -o /tmp/can_sleuth
/tmp/can_sleuth/bin/can_sleuth --help
```

```
$ ./main.py --help
usage: ./main.py [[-e | --emulate] [{-i | --interface} INTERFACE ] PAYLOAD [{-o | --output} OUTPUT]

Available Payloads/Systems: drive taipan drive25_26 taipan_spherical science25_26 ec25_26 led

Available Outputs: tui gui txt

E.g. to emulate+trace taipan:           `./main.py -e taipan`
     to trace drive on can2 with gui:   `./main.py --interface can2 drive -o gui`
     to emulate+trace drive+taipan:     `./main.py -e drive -e taipan`
```

Below, `./main.py` stands for `can_sleuth` (or `/tmp/can_sleuth/bin/can_sleuth`
if you built it as above).

Emulating (`-e`) is only allowed on a virtual canbus. To make one:
```
sudo ip link add vcan0 type vcan && sudo ip link set vcan0 up
./main.py -e -i vcan0 ec25_26
```

### Test frames

`test_frames/` has scripts that send CAN frames with `cansend` (from `can-utils`)
so you can check a tracer without hardware. Run the tracer on `vcan0` in one
terminal (without `-e`), then in another:
```
bash test_frames/qcmd.txt vcan0         # E&C QCMD (ec25_26)
bash test_frames/bb_science.txt vcan0   # BB Science Board (science25_26)
```
An optional second argument sets the pause in seconds between steps. The comment
beside each frame says what the tracer should show.

In the TUI the QCMD and BB board boxes have a first row, `CAN`, showing the last
frame received as `ID#payload` in hex (e.g. `0D1#7FFF`). Other devices can get
the same row by calling `showLastFrame()` right after `super().__init__()`.

At the top we have the Manager, which then has a list of outputs and a list of
devices as children. It will tell the devices to update their state, represented
by a collection of "attributes", and then the outputs to display the state of
attributes of all the devices (be it to a terminal, a csv file, or whatever).

Helper functions for creating all the devices in real systems/payloads are in
`systems.py`.


Output
- Terminal Curses TUI
- Graphical Qt
- CSV (just an idea)
- json (just an idea)

Main Runner

Devices
- BLCMD
- CMD (not implemented)
- Arm baseboard (not implemented)
- QCMD
- LED Driver (not implemented)
- Kiln (not implemented)
- BB (Brick & Butter) Science Board (tracer only)
- Misc Science stuff (not implemented)
- Battery

Systems (payloads):
- Taipan Arm
- Old Arm (not implemented)
- Drive
- Scraper (not implemented)
- Tile Placer (not implemented)
- Excavation & Construction 25/26 (`ec25_26`)
- Science 25/26 (`science25_26`, BB Science Board tracer only)

### QCMD

CAN IDs and data formats follow the ARCh 2026 CAN Bus Reference Sheet (sections 4.1 and 5.3).
Both devices take a dictionary of motor control CAN ID: motor name, e.g.
`{0x0D1: "bucket", 0x0C1: "arms"}`, so the same classes work for any payload that uses a QCMD.

- Tracer (`devices/qcmd_tracer.py`): shows each motor's last effort command (as % and
  approximate output voltage) and current limit.
- Emulator (`devices/qcmd_emulator.py`): shows the output each motor would actually produce.
  The real QCMD sends no telemetry, so the emulator does not send any CAN frames either.
  - The current limit is modelled as a cap on the effort (the real firmware limits current).
  - A motor stops if no command arrives for `COMMAND_TIMEOUT` (0.5 s). This is a placeholder
    until electrical confirms the firmware's real behaviour.

### BB Science Board

CAN IDs and data formats follow the ARCh 2026 CAN Bus Reference Sheet (sections 5.2 and 5.3).

- Tracer (`devices/bb_science_tracer.py`): shows the last command sent to each output port
  (servo angle, servo/DC motor effort, stepper steps), how many TOF/thermistor start and NIR
  requests were sent, and the thermistor, TOF and NIR telemetry the board sends back.
  - Ports default to the Space Resources board. Pass `portNames` to name the ports differently,
    e.g. for the BB board in the core chassis that drives the mast.
  - The board shows as disconnected until it sends telemetry, which only starts after `0x0E8`.

Devices have several attributes that can be logged/displayed

Attributes have:
- name
- width/height (for when displayed as text)
- units
- data
- raw data (just an idea)
- importance (just an idea) (i.e. important attrs always shown, but if you select one device you view all attrs.)

```
┌<J1>──────────────────────────┐┌<J3>──────────────────────────┐┌<J5>──────────────────────────┐
│velocity: 0                   ││velocity: 0                   ││velocity: 0                   │
│Qcurrent: 0                   ││Qcurrent: 0                   ││Qcurrent: 0                   │
│interval: None                ││interval: None                ││interval: None                │
│Dcurrent: None                ││Dcurrent: None                ││Dcurrent: None                │
│resolverPosition: 7951        ││resolverPosition: 19830       ││resolverPosition: 57271       │
│resolverVelocity: 31804       ││resolverVelocity: 14038       ││resolverVelocity: 33241       │
│power: None                   ││power: None                   ││power: None                   │
│voltage: None                 ││voltage: None                 ││voltage: None                 │
│temperature: None             ││temperature: None             ││temperature: None             │
│current: None                 ││current: None                 ││current: None                 │
│err: None                     ││err: WARN: MAGNETIC_ENCODER   ││err: None                     │
│msg: twitchFw                 ││msg: twitchFw                 ││msg: twitchBk                 │
└──────────────────────────────┘└──────────────────────────────┘└──────────────────────────────┘
┌<J2>──────────────────────────┐┌<J4>──────────────────────────┐┌<J6>──────────────────────────┐
│velocity: 0                   ││velocity: 0                   ││velocity: 0                   │
│Qcurrent: 0                   ││Qcurrent: 0                   ││Qcurrent: 0                   │
│interval: None                ││interval: None                ││interval: None                │
│Dcurrent: None                ││Dcurrent: None                ││Dcurrent: None                │
│resolverPosition: 35          ││resolverPosition: 57193       ││resolverPosition: 257         │
│resolverVelocity: 140         ││resolverVelocity: 32930       ││resolverVelocity: 1028        │
│power: None                   ││power: None                   ││power: None                   │
│voltage: None                 ││voltage: None                 ││voltage: None                 │
│temperature: None             ││temperature: None             ││temperature: None             │
│current: None                 ││current: None                 ││current: None                 │
│err: INFO: RESOLVER           ││err: GATE: RESOLVER_ZERO      ││err: None                     │
│msg: twitchBk                 ││msg: twitchBk                 ││msg: Pos: 0x0102              │
└──────────────────────────────┘└──────────────────────────────┘└──────────────────────────────┘
```
