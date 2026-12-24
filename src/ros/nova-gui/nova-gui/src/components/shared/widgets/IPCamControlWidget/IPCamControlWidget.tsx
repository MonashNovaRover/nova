import {Card, CardBody, CardHeader, CardProps} from "@heroui/react";
import {useBifrost} from "../../../../redux/actions/bifrost/useBifrostAction";
import {RosService} from "../../../../ros/services/rosService.ts";

import Joystick, {IJoystickChangeValue} from 'rc-joystick';

// Properties for the IPCamJoystickWidget component
export interface IIPCamJoystickWidgetProps extends CardProps {
}

const IPCamControlWidget: React.FC<IIPCamJoystickWidgetProps> = (props) => {
    //TODO: Also need an explicit stop button in the header.
    //TODO: Also zoom controls
    const bifrostMoveIPCam = useBifrost({service: RosService.MOVE_IP_CAM});
    const bifrostZoomIPCam = useBifrost({service: RosService.ZOOM_IP_CAM});
    const bifrostStopIPCam = useBifrost({service: RosService.STOP_IP_CAM});
    // Settings needed for normalising the distance measured by joystick to between 0 and 1
    const joystickBaseRadius = 75;
    const joystickInsideMode = false

    const moveIPCam = (x: number, y: number) => bifrostMoveIPCam.callService({
        velocity: [x, y]
    });

    const handleJoystickUpdate = (val: IJoystickChangeValue) => {
        const {distance, angle} = val
        const normalDistance = Math.min(1, Math.max(0, distance / joystickBaseRadius))

        moveIPCam(
            normalDistance * Math.cos((angle || 0) * Math.PI / 180) || 0,
            normalDistance * Math.sin((angle || 0) * Math.PI / 180) || 0
        )

        //TODO: Reduce ROS spam
        //TODO: Also maybe round values up to a point so slight movements does not cause it to jitter every throttle value
        //TODO: Also make the throttle value a constant
    }

    return (
        <Card className="no-scroll" {...props}>
            <CardHeader>
                <span>IP Camera Control</span>
            </CardHeader>
            <CardBody>
                <div className="relative m-8">
                    <Joystick baseRadius={joystickBaseRadius} insideMode={joystickInsideMode}
                              throttle={500}
                              onChange={(val) => handleJoystickUpdate(val)}/>
                </div>
            </CardBody>
        </Card>
    )
};

export default IPCamControlWidget;