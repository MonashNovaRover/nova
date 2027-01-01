#!/usr/bin/python3
"""
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
Monash Nova Rover Team

Controls IP cameras' pan, tilt and zoom depending
  on ROS messages.
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
SERVICES:
  - /electronics/ip_cam/move  [MoveIPCam]
  - /electronics/ip_cam/zoom  [ZoomIPCam]
  - /electronics/ip_cam/stop  [StopIPCam]
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
EVENTS:
  - <hardware_name>/stop_pan_tilt
  - <hardware_name>/stop_zoom
COMMAND INTERFACES:
  - <hardware_name>/pan_tilt_velocity [x (-1 to 1), y (-1 to 1)]
  - <hardware_name>/zoom_velocity (-1 to 1)
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
PACKAGE: 	python_control2
AUTHOR(S):	Tharuke Jayasinghe
CREATION:	13/12/2026
EDITED:		13/12/2026
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
"""
from typing import Optional

from nova_interfaces.srv import MoveIPCam, MoveIPCam_Request, MoveIPCam_Response, StopIPCam, StopIPCam_Request, \
    StopIPCam_Response, ZoomIPCam, ZoomIPCam_Request, ZoomIPCam_Response
from teleop_python_utils import EventCollection
from ..controller_manager.Interface import Interface, InterfaceCollection
from ..controller_manager.Contexts import Contexts
from ..controllers.Controller import Controller


class IPCameraController(Controller):
    pantilt_velo_cmd: Interface
    zoom_velo_cmd: Interface

    def __init__(self, contexts: Contexts, hardware_name: str):
        """
        Constructor for IPCameraController.

        :param contexts: A collection of dependency injection class instances you can index by class type.
        :param hardware_name: Name of hardware interface being used.
        """
        super().__init__(contexts)

        self.hardware_name = hardware_name

        # Set up services
        self.move_service = self.node.create_service(MoveIPCam, "/electronics/ip_cam/move", self.move_callback)
        self.zoom_service = self.node.create_service(ZoomIPCam, "/electronics/ip_cam/zoom", self.zoom_callback)
        self.stop_service = self.node.create_service(StopIPCam, "/electronics/ip_cam/stop", self.stop_callback)

        # Get events
        self.stop_pan_tilt_event = None
        self.stop_zoom_event = None
        if EventCollection in contexts:
            events = contexts[EventCollection]
            self.stop_pan_tilt_event = events.get(f"{hardware_name}/stop_pan_tilt")
            self.stop_zoom_event = events.get(f"{hardware_name}/stop_zoom")
        else:
            self.logger.error("Could not find EventCollection in the python control contexts, falling back to setting velocity = 0.")

    def on_configure(self, command_interfaces: InterfaceCollection, state_interfaces: InterfaceCollection) -> Optional[
        bool]:
        """
        Sets up controller.

        :param command_interfaces: A collection of Interfaces used to send messages to hardware. Get any command
        interfaces you need from this, then store them in member variables.
        :param state_interfaces: A collection of Interfaces containing the current state of the robot. Get any state
        interfaces you need from this, then store them in member variables.
        :returns: None or True if configured successfully. False otherwise.
        """
        # Save references to interfaces
        self.pantilt_velo_cmd = command_interfaces[f"{self.hardware_name}/pan_tilt_velocity"]
        self.zoom_velo_cmd = command_interfaces[f"{self.hardware_name}/zoom_velocity"]

        # Initialise values to starting velocities
        self.pantilt_velo_cmd.value = [0, 0]
        self.zoom_velo_cmd.value = 0

    def on_update(self, now: float | int, period: float | int):
        """
        Called on every update. You should read values from state interfaces, and set values on command interfaces
            here.
        :param now: The current time, in seconds
        :param period: The time elapsed since the last update, in seconds.
        """
        pass

    def move_callback(self, request: MoveIPCam_Request, response: MoveIPCam_Response) -> MoveIPCam_Response:
        """
        Start camera movements (pan and tilt) when move service is triggered.

        :param request: The service request with a velocity list for [pan, tilt]
        :param response: Response to return after request has been processed.
        :return: Response for request containing whether the operation was successful.
        """
        try:
            self.pantilt_velo_cmd.value = request.velocity
            self.logger.debug(f"Successfully processed move service request: velocity={request.velocity}")
            response.success = True
        except Exception as e:
            self.logger.error(f"An error occurred while trying to move IP camera: {e}")
            response.success = False

        return response

    def zoom_callback(self, request: ZoomIPCam_Request, response: ZoomIPCam_Response) -> ZoomIPCam_Response:
        """
        Start camera zooming when zoom service is triggered.

        :param request: The service request with a velocity for zoom.
        :param response: Response to return after request has been processed.
        :return: Response for request containing whether the operation was successful.
        """
        try:
            self.zoom_velo_cmd.value = request.velocity
            self.logger.debug(f"Successfully processed zoom service request: velocity={request.velocity}")
            response.success = True
        except Exception as e:
            self.logger.error(f"An error occurred while trying to zoom IP camera: {e}")
            response.success = False

        return response

    def stop_callback(self, request: StopIPCam_Request, response: StopIPCam_Response) -> StopIPCam_Response:
        """
        Stop camera movements when stop service is triggered.

        :param request: The service request with bools that determine which camera services to stop.
        :param response: Response to return after request has been processed.
        :return: Response for request containing whether the operation was successful.
        """
        try:
            # Handle pan tilt
            if request.stop_pan_tilt:
                if self.stop_pan_tilt_event:
                    self.stop_pan_tilt_event.invoke()
                else:
                    self.pantilt_velo_cmd.value = [0, 0]

            # Handle zoom
            if request.stop_zoom:
                if self.stop_zoom_event:
                    self.stop_zoom_event.invoke()
                else:
                    self.zoom_velo_cmd.value = 0

            self.logger.debug(f"Successfully processed stop request: PT={request.stop_pan_tilt}, Z={request.stop_zoom}")
            response.success = True
        except Exception as e:
            self.logger.error(f"An error occurred while trying to stop IP camera: {e}")
            response.success = False

        return response
