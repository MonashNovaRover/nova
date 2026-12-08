# arm_presets

Records the arm's current joint positions (j1-j6) under a name and saves them to a YAML file. Part of #1236 (work in progress).

- Service `/arm/presets/record` (`arm_interfaces/srv/StringTrigger`, `value` = preset name)
- Topic `/arm/presets/list` (`arm_interfaces/msg/PresetList`)
