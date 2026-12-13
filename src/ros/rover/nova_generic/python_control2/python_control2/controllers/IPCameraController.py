#!/usr/bin/python3
"""
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
Monash Nova Rover Team

Controls IP cameras' pan, tilt and zoom depending
  on ROS messages.
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
EVENTS:
  - <hardware_name>/stop_pan_tilt
  - <hardware_name>/stop_zoom
COMMAND INTERFACES:
  - <hardware_name>/pan_tilt_velocity [x (-1 to 1), y (-1 to 1)]
  - <hardware_name>/zoom_velocity (-1 to 1)
TODO: Add ROS stuff
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
PACKAGE: 	python_control2
AUTHOR(S):	Tharuke Jayasinghe
CREATION:	13/12/2026
EDITED:		13/12/2026
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
"""
from typing import Optional
from teleop_python_utils import EventCollection
from ..controller_manager.Interface import Interface, InterfaceCollection
from ..controller_manager.Contexts import Contexts
from ..controllers.Controller import Controller

class IPCameraController(Controller):

    def __init__(self, contexts: Contexts, hardware_name: str):
        """
        Constructor for IPCameraController.

        :param contexts: A collection of dependency injection class instances you can index by class type.
        :param hardware_name: Name of hardware interface being used.
        """
        super().__init__(contexts)

        self.hardware_name = hardware_name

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
        Sets up controller. Connects to the camera and gets its capabilities, and initializes stored values accordingly.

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

    # TODO: Define an on_request.
