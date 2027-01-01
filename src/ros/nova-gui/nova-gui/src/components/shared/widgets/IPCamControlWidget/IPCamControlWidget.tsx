import {
    Button,
    Card,
    CardBody,
    CardHeader,
    CardProps,
    Dropdown,
    DropdownItem,
    DropdownMenu,
    DropdownTrigger,
    NumberInput,
    Select,
    SelectItem,
    Tooltip
} from "@heroui/react";
import {useBifrost} from "../../../../redux/actions/bifrost/useBifrostAction";
import {RosService} from "../../../../ros/services/rosService.ts";

import Joystick, {IJoystickChangeValue} from 'rc-joystick';
import React, {useCallback, useState} from "react";
import {Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp} from "react-feather";
import {Joystick as JoyIcon, Dpad, Stop, SymmetryVertical} from "react-bootstrap-icons";

// Properties for the IPCamJoystickWidget component
export interface IIPCamJoystickWidgetProps extends CardProps {
}

const IPCamControlWidget: React.FC<IIPCamJoystickWidgetProps> = (props) => {
    const bifrostMoveIPCam = useBifrost({service: RosService.MOVE_IP_CAM});
    const bifrostZoomIPCam = useBifrost({service: RosService.ZOOM_IP_CAM});
    const bifrostStopIPCam = useBifrost({service: RosService.STOP_IP_CAM});

    // Settings needed for normalising the distance measured by joystick to between 0 and 1.
    // The logic in handleMoveJoystickUpdate assumes insideMode is false! Please keep this in mind when modifying.
    const moveJoystickSettings = {
        baseRadius: 75,
        insideMode: false,
        throttleMS: 100
    }

    // The logic in handleZoomJoystickUpdate assumes insideMode is false! Please keep this in mind when modifying.
    const zoomJoystickSettings = {
        baseRadius: 50,
        insideMode: false,
        throttleMS: 100
    }

    const [inputMethod, setInputMethod] = useState("dpad")
    const [speed, setSpeed] = useState<number>(1)
    const [invertX, setInvertX] = useState<boolean>(false)
    const [invertY, setInvertY] = useState<boolean>(true)
    const [prevMoveVelocity, setPrevMoveVelocity] = useState<number[]>([0, 0])
    const [prevZoomVelocity, setPrevZoomVelocity] = useState<number>(0)

    // How many decimal places movement velocities should be rounded.
    // This prevents stop-starting of camera movement due to new ONVIF calls with minute changes in velocity + ROS spam
    // when in reality the high precisions may be unlikely to lead to perceivable velocity change due to hardware limits
    const velocityPrecision = 2

    const roundVelocity = (velocity: number) => {
        const multiplier = 10 ** velocityPrecision
        return Math.round(velocity * multiplier) / multiplier;
    }

    const moveIPCam = useCallback((x: number, y: number) => bifrostMoveIPCam.callService(
        {
            velocity: [x, y]
        },
        {responseToast: false}), [bifrostMoveIPCam]);

    const zoomIPCam = useCallback((velocity: number) => bifrostZoomIPCam.callService(
        {
            velocity: velocity
        },
        {responseToast: false}), [bifrostZoomIPCam]);

    const stopIPCam = useCallback((panTilt: boolean, zoom: boolean) => bifrostStopIPCam.callService(
        {
            stop_pan_tilt: panTilt,
            stop_zoom: zoom
        },
        {responseToast: false}), [bifrostStopIPCam]);

    const handleMoveJoystickUpdate = (val: IJoystickChangeValue) => {
        const {distance, angle} = val;
        const normalDistance = Math.min(1, Math.max(0, distance / moveJoystickSettings.baseRadius));

        const invertMultiplierX: number = invertX ? -1 : 1;
        const invertMultiplierY: number = invertY ? -1 : 1;

        const xVelocity = invertMultiplierX * (normalDistance * Math.cos((angle || 0) * Math.PI / 180) || 0);
        const yVelocity = invertMultiplierY * (normalDistance * Math.sin((angle || 0) * Math.PI / 180) || 0);

        const roundedXVelocity = roundVelocity(xVelocity);
        const roundedYVelocity = roundVelocity(yVelocity);

        if (prevMoveVelocity[0] == roundedXVelocity && prevMoveVelocity[1] == roundedYVelocity) {
            return;
        }

        if (roundedXVelocity == 0 && roundedYVelocity == 0) {
            stopIPCam(true, false);
        } else {
            moveIPCam(
                roundedXVelocity,
                roundedYVelocity
            );
        }

        setPrevMoveVelocity([roundedXVelocity, roundedYVelocity]);
    }

    const handleZoomJoystickUpdate = (val: IJoystickChangeValue) => {
        const {distance, angle} = val;
        const normalDistance = Math.min(1, Math.max(0, distance / zoomJoystickSettings.baseRadius));
        const velocity = roundVelocity(normalDistance * Math.sin((angle || 0) * Math.PI / 180) || 0);

        if (prevZoomVelocity == velocity) {
            return;
        }

        if (velocity == 0) {
            stopIPCam(false, true);
        } else {
            zoomIPCam(velocity);
        }

        setPrevZoomVelocity(velocity);
    }

    const handleKeyDown = useCallback(
        (e: React.KeyboardEvent<HTMLDivElement>) => {
            if (e.repeat) return;

            const invertMultiplierX: number = invertX ? -1 : 1
            const invertMultiplierY: number = invertY ? -1 : 1

            switch (e.key) {
                case "ArrowUp":
                    e.preventDefault();
                    moveIPCam(0, speed * invertMultiplierY);
                    break;
                case "ArrowDown":
                    e.preventDefault();
                    moveIPCam(0, -speed * invertMultiplierY);
                    break;
                case "ArrowLeft":
                    e.preventDefault();
                    moveIPCam(-speed * invertMultiplierX, 0);
                    break;
                case "ArrowRight":
                    e.preventDefault();
                    moveIPCam(speed * invertMultiplierX, 0);
                    break;
                case "s":
                    e.preventDefault();
                    stopIPCam(true, true);
                    break;
                case "+":
                case "=":
                    e.preventDefault();
                    zoomIPCam(speed);
                    break;
                case "-":
                    e.preventDefault();
                    zoomIPCam(-speed);
                    break;
            }
        },
        [moveIPCam, stopIPCam, zoomIPCam, invertX, invertY, speed]
    );

    const handleKeyUp = useCallback(
        (e: React.KeyboardEvent<HTMLDivElement>) => {
            if (e.repeat) return;

            const movementKeys = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];
            const zoomKeys = ["+", "=", "-"];

            if (movementKeys.includes(e.key)) stopIPCam(true, false);
            if (zoomKeys.includes(e.key)) stopIPCam(false, true);
        },
        [stopIPCam]
    );

    return (
        <Card className="no-scroll" {...props}>
            <CardHeader className="flex flex-row gap-3 pb-0">
                <span className="flex-1 shrink-[3]">IP Camera Control</span>
                <Dropdown className="m-0" closeOnSelect={false}>
                    <DropdownTrigger>
                        <div>
                            <Tooltip
                                className="text-tiny text-default-500 rounded-md"
                                content="Invert controls"
                                placement="top"
                            >
                                <Button
                                    isIconOnly
                                    size="sm"
                                    variant="flat"
                                    aria-label="Invert controls"
                                    onPressStart={(e) => e.continuePropagation()}
                                    onPressEnd={(e) => e.continuePropagation()}
                                >
                                    <SymmetryVertical/>
                                </Button>
                            </Tooltip>
                        </div>
                    </DropdownTrigger>
                    <DropdownMenu aria-label="Invert controls menu">
                        <DropdownItem key="xinvert" startContent={invertX ? <Check/> : <></>}
                                      onPress={() => setInvertX(!invertX)}>
                            Invert x-axis
                        </DropdownItem>
                        <DropdownItem key="yinvert" startContent={invertY ? <Check/> : <></>}
                                      onPress={() => setInvertY(!invertY)}>
                            Invert y-axis
                        </DropdownItem>
                    </DropdownMenu>
                </Dropdown>
                {
                    inputMethod == "dpad" && (
                        <Tooltip
                            className="text-tiny text-default-500 rounded-md"
                            content="Speed (between 0 and 1)"
                            placement="top"
                            offset={14}
                        >
                            <NumberInput
                                className="min-w-16 w-16"
                                size="sm"
                                minValue={0}
                                maxValue={1}
                                step={1 / 10 ** velocityPrecision}
                                defaultValue={speed}
                                onValueChange={setSpeed}
                            />
                        </Tooltip>
                    )
                }
                <Select
                    className="shrink-[2] w-32"
                    size="sm"
                    defaultSelectedKeys={[inputMethod]}
                    startContent={inputMethod == "dpad" ? <Dpad/> : <JoyIcon/>}
                    disallowEmptySelection={true}
                    onChange={(e) => setInputMethod(e.target.value)}>
                    <SelectItem key="dpad" startContent={<Dpad/>}>D-Pad</SelectItem>
                    <SelectItem key="joystick" startContent={<JoyIcon/>}>Joystick</SelectItem>
                </Select>
            </CardHeader>
            <CardBody>
                <div
                    className={`flex flex-row items-center justify-center gap-10 flex-wrap ${inputMethod == "dpad" ? "outline-none focus:ring-2 focus:ring-primary rounded-lg" : ""}`}
                    tabIndex={inputMethod == "dpad" ? 0 : undefined}
                    onKeyDown={inputMethod == "dpad" ? handleKeyDown : undefined}
                    onKeyUp={inputMethod == "dpad" ? handleKeyUp : undefined}
                >
                    {
                        inputMethod == "joystick" && (
                            <Joystick baseRadius={moveJoystickSettings.baseRadius}
                                      insideMode={moveJoystickSettings.insideMode}
                                      throttle={moveJoystickSettings.throttleMS}
                                      onChange={(val) => handleMoveJoystickUpdate(val)}
                            />
                        )
                    }
                    {
                        inputMethod == "dpad" && (
                            <div className="flex flex-col items-center gap-2">
                                {/* Up button */}
                                <Button
                                    isIconOnly
                                    size="lg"
                                    variant="flat"
                                    onPressStart={() => moveIPCam(0, speed * (invertY ? -1 : 1))}
                                    onPressEnd={() => stopIPCam(true, false)}
                                    aria-label="Tilt up"
                                >
                                    <ChevronUp size={28}/>
                                </Button>

                                {/* Left, center, Right row */}
                                <div className="flex flex-row items-center gap-2">
                                    <Button
                                        isIconOnly
                                        size="lg"
                                        variant="flat"
                                        onPressStart={() => moveIPCam(-speed * (invertX ? -1 : 1), 0)}
                                        onPressEnd={() => stopIPCam(true, false)}
                                        aria-label="Pan left"
                                    >
                                        <ChevronLeft size={28}/>
                                    </Button>

                                    {/* Center indicator */}
                                    <div className="w-12 h-12 flex items-center justify-center">
                                        <Button
                                            isIconOnly
                                            size="lg"
                                            variant="flat"
                                            onPress={() => stopIPCam(true, false)}
                                            aria-label="Stop"
                                        >
                                            <Stop size={28}/>
                                        </Button>
                                    </div>

                                    <Button
                                        isIconOnly
                                        size="lg"
                                        variant="flat"
                                        onPressStart={() => moveIPCam(speed * (invertX ? -1 : 1), 0)}
                                        onPressEnd={() => stopIPCam(true, false)}
                                        aria-label="Pan right"
                                    >
                                        <ChevronRight size={28}/>
                                    </Button>
                                </div>

                                {/* Down button */}
                                <Button
                                    isIconOnly
                                    size="lg"
                                    variant="flat"
                                    onPressStart={() => moveIPCam(0, -speed * (invertY ? -1 : 1))}
                                    onPressEnd={() => stopIPCam(true, false)}
                                    aria-label="Tilt down"
                                >
                                    <ChevronDown size={28}/>
                                </Button>
                            </div>
                        )
                    }
                    <div className="flex flex-col items-center gap-1">
                        <Joystick className="!rounded-2xl"
                                  baseRadius={zoomJoystickSettings.baseRadius}
                                  insideMode={zoomJoystickSettings.insideMode}
                                  throttle={zoomJoystickSettings.throttleMS}
                                  // Removed due to visual bugs where other joysticks also lose left and right arrows
                                  // despite not having renderArrows set. I have left this here in case it gets fixed
                                  // upstream in the future, or in case anyone can improve my approach.
                                  // renderArrows={{
                                  //     // Hide left and right arrows
                                  //     Left: () => <div/>,
                                  //     Right: () => <div/>
                                  // }}
                                  lockX={true}
                                  onChange={(val) => handleZoomJoystickUpdate(val)}
                        />
                        <span className="text-sm text-gray-400">Zoom</span>
                    </div>
                </div>
            </CardBody>
        </Card>
    )
};

export default IPCamControlWidget;