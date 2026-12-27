import {FC} from "react";
import {BaseCameraComponentProps} from "../CameraComponent.tsx";
import IPCamControlWidget from "../../../shared/widgets/IPCamControlWidget/IPCamControlWidget.tsx";

export const IPCamControlCameraComponent: FC<BaseCameraComponentProps> = (_: BaseCameraComponentProps) => {
    return (
        <div>
            <IPCamControlWidget />
        </div>
    )
}

export default IPCamControlCameraComponent;