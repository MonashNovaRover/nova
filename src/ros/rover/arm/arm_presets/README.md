# arm_presets

This package lets you save the arm's current pose (the j1-j6 joint positions) under a name, so the arm can go back to it later. It's part of #1236 and still a work in progress.

## Run

```
ros2 run arm_presets preset_manager.py --ros-args -p presets_file:=/tmp/test_presets.yaml
```

- `presets_file` is where the presets get saved. It defaults to `presets.yaml` in this package under `~/nova`, so set it to something like `/tmp/test_presets.yaml` when you're testing.
- `source` is optional and defaults to `real`. Just set it to `mock` if you're using the mock arm, it only gets saved next to each preset so we know where it came from.
- `velocity_scale` is optional and defaults to `0.5`. It's how fast go moves the arm, as a fraction of the planner's joint speed limits.

## Interfaces

- Service `/arm/presets/record` (`arm_interfaces/srv/StringTrigger`): send the preset name in `value` and it saves the arm's current pose. It will say no if the name is empty or already taken, or if it hasn't heard from the arm recently.
- Service `/arm/presets/list` (`arm_interfaces/srv/ListPresets`): send an empty request and it returns the names of everything saved so far, which is what the GUI shows.
- Service `/arm/presets/go` (`arm_interfaces/srv/StringTrigger`): send a preset name in `value` and the arm moves there. Teleop has to be in Path Planning mode first, otherwise it will say no.
- Topic `/arm/presets/status` (`std_msgs/msg/String`): how the last go is doing, e.g. "Moving to 'stow'".

## GUI

The Arm Presets widget is a tile on the post landing cameras page (`/arc/cameras/post-landing`). It shows the live joint positions, records the current pose, lists what's saved and has the Go button.

## Saved file

This is what ends up in the YAML file, one entry per preset:

```yaml
stow:
  joints: [j1, j2, j3, j4, j5, j6]
  positions: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6]
  recorded: '2026-12-19T01:30:27'
  source: mock
```

## Try it

1. Start the mock arm with `mros2 launch arm_bringup mock.launch.py`.
2. Run the node like in the Run section, but add `-p source:=mock`.
3. Record a pose: `mros2 service call /arm/presets/record arm_interfaces/srv/StringTrigger "{value: 'test'}"`
4. Check the list with `mros2 service call /arm/presets/list arm_interfaces/srv/ListPresets '{}'`. You should see `test` in there.
