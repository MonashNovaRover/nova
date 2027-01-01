import { Button, Card, CardBody, CardHeader, CardProps, Input } from "@heroui/react";
import React, { useEffect, useEffectEvent, useState } from "react";
import { RefreshCw } from "react-feather";
import toast from "react-hot-toast";
import { useSelector } from "react-redux";
import { useBifrost } from "../../../redux/actions/bifrost/useBifrostAction.ts";
import { BifrostConnectionStatus } from "../../../redux/models/bifrost/BifrostTypes.ts";
import { RootState } from "../../../redux/RootState.ts";
import {
  IRosArmInterfacesListPresetsResponse,
  IRosArmInterfacesStringTriggerResponse,
} from "../../../ros/rosTypes.ts";
import { RosService } from "../../../ros/services/rosService.ts";
import { RosTopic } from "../../../ros/topics/rosTopic.ts";
import JointPositions from "./JointPositions.tsx";

/**
 * Lists the saved arm presets, records new ones and sends the arm to one
 * (arm_presets/preset_manager.py).
 */
const PresetsWidget: React.FC<CardProps> = (props) => {
  const listBifrost = useBifrost({ service: RosService.ARM_PRESET_LIST });
  const recordBifrost = useBifrost({ service: RosService.ARM_PRESET_RECORD });
  const goBifrost = useBifrost({
    service: RosService.ARM_PRESET_GO,
    topic: RosTopic.ARM_PRESET_STATUS,
  });
  const connectionStatus = useSelector(
    (state: RootState) => state.bifrostStatus.connectionStatus
  );
  const goStatus = useSelector((state: RootState) => state.armPresetStatusStore.data);

  const [names, setNames] = useState<string[]>([]);
  const [newName, setNewName] = useState("");
  const [selected, setSelected] = useState("");

  // Ask the node which presets are saved
  const fetchList = () => {
    listBifrost.callService({}, {
      handleResponse: (response) => {
        const list = response as IRosArmInterfacesListPresetsResponse;
        setNames(list.names);
      },
    });
  };

  // fetchList is new on every render, so if the effect below watched it,
  // we'd ask the node for the list non-stop. useEffectEvent lets the effect
  // call it without watching it
  const onConnected = useEffectEvent(() => {
    fetchList();
  });

  // Ask for the list once, when rosbridge connects
  useEffect(() => {
    if (connectionStatus === BifrostConnectionStatus.CONNECTED) {
      onConnected();
    }
  }, [connectionStatus]);

  // Get live goStatus updates
  useEffect(() => {
    goBifrost.syncWithTopic();
  }, [goBifrost]);

  // Can't record an empty name or one that's taken
  const presetName = newName.trim();
  const isEmpty = presetName === "";
  const isTaken = names.includes(presetName);
  const canRecord = !isEmpty && !isTaken;

  // We only send the name, the node already has the joints
  const record = () => {
    recordBifrost.callService({ value: presetName }, {
      handleResponse: (response) => {
        const reply = response as IRosArmInterfacesStringTriggerResponse;
        if (!reply.success) {
          toast.error(reply.message);
          return;
        }

        toast.success(reply.message);
        setNewName("");
        fetchList();
      },
    });
  };

  // The reply only says if the goal was sent, goStatus says how the move went
  const go = () => {
    goBifrost.callService({ value: selected }, {
      handleResponse: (response) => {
        const reply = response as IRosArmInterfacesStringTriggerResponse;
        if (reply.success) {
          toast.success(reply.message);
        } else {
          toast.error(reply.message);
        }
      },
    });
  };

  let goLabel = "Select a preset to go to";
  if (selected !== "") {
    goLabel = `Go to ${selected}`;
  }

  return (
    <Card {...props}>
      <CardHeader className="text-h1 pb-0 justify-between">
        Arm Presets
        <Button isIconOnly size="sm" aria-label="Refresh presets" onPress={fetchList}>
          <RefreshCw size={16} />
        </Button>
      </CardHeader>
      <CardBody className="flex flex-col gap-2">
        <JointPositions />

        {/* Name box and Record */}
        <div className="flex flex-row gap-2">
          <Input
            size="sm"
            label="Preset name"
            value={newName}
            onValueChange={setNewName}
          />
          <Button className="h-12" color="primary" isDisabled={!canRecord} onPress={record}>
            Record
          </Button>
        </div>

        {/* Saved presets, click one to select it */}
        <div className="flex flex-row flex-wrap gap-2">
          {names.length === 0 && <span className="text-small">No presets yet</span>}
          {names.map((name) => (
            <Button
              key={name}
              size="sm"
              color={name === selected ? "primary" : "default"}
              onPress={() => setSelected(name)}
            >
              {name}
            </Button>
          ))}
        </div>

        {/* Go and its status */}
        <Button color="success" isDisabled={selected === ""} onPress={go}>
          {goLabel}
        </Button>
        {goStatus !== "" && <span className="text-small">{goStatus}</span>}
      </CardBody>
    </Card>
  );
};

export default PresetsWidget;
