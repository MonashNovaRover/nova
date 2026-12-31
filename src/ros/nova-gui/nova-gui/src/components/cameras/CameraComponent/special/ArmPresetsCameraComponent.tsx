import {BaseCameraComponentProps} from "../CameraComponent.tsx";
import {FC} from "react";
import PresetsWidget from "../../../arm/PresetsWidget/PresetsWidget.tsx";

// Lets the presets widget sit in the camera grid, like the drive widgets
export const ArmPresetsCameraComponent: FC<BaseCameraComponentProps> = (_: BaseCameraComponentProps) => {
  return (
    <div>
      <PresetsWidget/>
    </div>
  )
}

export default ArmPresetsCameraComponent;
