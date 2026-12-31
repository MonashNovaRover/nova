import React, { useEffect } from "react";
import { useSelector } from "react-redux";
import { useBifrost } from "../../../redux/actions/bifrost/useBifrostAction.ts";
import { RootState } from "../../../redux/RootState.ts";
import { RosTopic } from "../../../ros/topics/rosTopic.ts";
import { getJointPosition } from "../../../utils.ts";

const JOINTS = [
  { name: "j1", label: "J1" },
  { name: "j2", label: "J2" },
  { name: "j3", label: "J3" },
  { name: "j4", label: "J4" },
  { name: "j5", label: "J5" },
  { name: "j6", label: "J6" },
];

/**
 * Live j1-j6 positions, so the operator can see the pose they're about to record.
 */
const JointPositions: React.FC = () => {
  const bifrost = useBifrost({ topic: RosTopic.ARM_TELEMETRY_JOINT_STATES });
  const jointStates = useSelector((state: RootState) => state.armTelemetryJointStateStore);

  // Get live joint updates
  useEffect(() => {
    bifrost.syncWithTopic();
  }, [bifrost]);

  // Show "-" when there's no reading, a fake 0.00 would look like a real pose
  const formatPosition = (joint: string) => {
    const hasJoint = jointStates.name.includes(joint);
    const position = getJointPosition(joint, jointStates);

    if (!hasJoint || !Number.isFinite(position)) {
      return "-";
    }
    return `${position.toFixed(2)} rad`;
  };

  return (
    <div className="grid grid-cols-3 gap-2">
      {JOINTS.map(({ name, label }) => (
        <div key={name} className="rounded-lg bg-content2 p-1 text-center">
          <div className="text-sm tracking-widest">{label}</div>
          <div className="text-small font-semibold">{formatPosition(name)}</div>
        </div>
      ))}
    </div>
  );
};

export default JointPositions;
