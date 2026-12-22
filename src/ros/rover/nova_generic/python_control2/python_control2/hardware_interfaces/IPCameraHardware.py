#!/usr/bin/python3
"""
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
Hardware interface for connecting to and controlling
ONVIF compatible IP cameras.

This interface uses continuous pan, tilt and zoom.
If the camera does not support continuous movement in
panning and tilting or zoom, setting the velocity for
those unsupported ones will NOT work.

Ongoing pan and tilt movements, and ongoing zoom
movements, can be stopped by invoking
"<name>/stop_pan_tilt" and "<name>/stop_zoom" events
respectively. (found in the EventCollection context)

You may also simply set the velocity to zero, but
this may be unreliable if the camera does not correctly
interpret this value (though the ONVIF spec says
this shouldn't be the case).
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
EVENTS:
  - <name>/stop_pan_tilt
  - <name>/stop_zoom
COMMAND INTERFACES:
  - <name>/pan_tilt_velocity [x (-1 to 1), y (-1 to 1)]
  - <name>/zoom_velocity (-1 to 1)

  The velocities are clamped within the hardware interface,
  so you can pass values in directly without clamping
  beforehand.
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
PACKAGE: 	python_control2
AUTHOR(S):	Tharuke Jayasinghe
CREATION:	24/11/2026
EDITED:		06/12/2026
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
TODO:
 - https://www.onvif.org/onvif/specs/srv/ptz/ONVIF-PTZ-Service-Spec.pdf
 - Note: I should add my choice to use generic in the pull request - using anything other than the generic means we need to do additional calculations (at least from what the spec sheet says), so it would be less GENERIC LMAO AS THE NAME SUGGESTS to different cameras
   - Also makes joystick control more elegant (no need to convert stuff to -1 to 1 when we got it directly)
   - Though a possible improvement would be to check all supported spaces.
     - Though is there a point, because ONVIF spec says generic is the minimum to support. So we can assume that the rest will be unsupported too? So is it worth it? /shrug
 - Many possible improvements:
   - See code
   - Just because the camera does not support CONTINUOUS movement does not mean it can't support it altogether.
     - e.g. Relative might still be supported. We can handle these cases to make it more robust (or pick a better cam smhsmh LMAO).
       - SupportedPTZSpaces in PTZ nodes is useful
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
"""
from typing import Optional

from onvif.client import ONVIFClient
from onvif.services import PTZ
from onvif.utils.exceptions import ONVIFOperationException
from teleop_python_utils import EventCollection

from ..controller_manager.Interface import InterfaceCollection, Interface
from .HardwareInterface import HardwareInterface
from ..controller_manager.Contexts import Contexts


def clamp(values: list[float | int], min_bound: float | int, max_bound: float | int) -> list[float | int]:
    """
    Clamps values to within provided bounds.

    :param values: A list of values to clamp to bounds.
    :param max_bound: The maximum each value can be.
    :param min_bound: The minimum each value can be.
    :return: The list of values provided clamped to provided bounds.
    """
    clamped_values: list[float | int] = []

    for value in values:
        new_value = min(max(value, min_bound), max_bound)
        clamped_values.append(new_value)

    return clamped_values


def get_velocity_generic_space_uri(spaces: list[dict]) -> str:
    """
    Finds a VelocityGenericSpace URI from a provided list of camera coordinate spaces.

    Each of these spaces are usually in the form:
    {'URI': '', 'XRange': {},'YRange': {}}
    This method checks the URI field and needs it to function correctly (otherwise will return "").

    :param spaces: A list of camera coordinate spaces.
    :return: A URI containing "VelocityGenericSpace" (case-insensitive) within one of the spaces, "" if not found.
    """
    for space in spaces:
        space_uri = getattr(space, "URI", "")
        if "velocitygenericspace" in space_uri.lower():
            return space_uri

    return ""


class IPCameraHardware(HardwareInterface):
    ip: str
    port: int
    username: str
    password: str
    req_timeout: int

    pantilt_velo_cmd: Interface
    zoom_velo_cmd: Interface

    cam: ONVIFClient
    media_profile_token: str
    ptz: PTZ

    def __init__(self, contexts: Contexts, ip: str, port: int, username: str, password: str, req_timeout=10):
        """
        Constructor, deferred until the control manager has been spun.

        If you override this method, and want to add your own arguments, just make sure contexts is the FIRST arg

        :param contexts: A collection of dependency injection class instances you can index by class type.
        :param ip: IP of the camera.
        :param port: Port of the camera.
        :param username: Username for camera authentication.
        :param password: Password for camera authentication.
        :param req_timeout: Request timeout for **each** ONVIF command (in seconds). Default: 10 seconds
        """
        super().__init__(contexts)

        self.pantilt_velo_space_uri: str = ""
        self.zoom_velo_space_uri: str = ""

        self.last_pantilt_velo: list[float | int] = []
        self.last_zoom_velo: float | int = -2

        self.declare_parameter("ip", ip, "IP of the camera")
        self.declare_parameter("port", port, "Port of the camera")
        self.declare_parameter("username", username, "Username for camera log-in")
        self.declare_parameter("password", password, "Password for camera log-in")
        self.declare_parameter("req_timeout", req_timeout, "Request timeout for each ONVIF command (in seconds)")

        # Setup stop event callbacks.
        if EventCollection in contexts:
            events = contexts[EventCollection]
            events[f"{self.name}/stop_pan_tilt"].add_callback(self.stop_pan_tilt)
            events[f"{self.name}/stop_zoom"].add_callback(self.stop_zoom)
        else:
            self.logger.error("Could not find EventCollection in the python control contexts, cannot set up stop_pan_tilt and stop_zoom events.")
            self.logger.warning("Any stop calls through events will not work. Stops with setting velocity to 0 should still work.")

    def on_configure(self, command_interfaces: InterfaceCollection, state_interfaces: InterfaceCollection) -> Optional[
        bool]:
        """
        Used to set up your HardwareInterface. Run once before any other class method.
        Use this method to get data from self.node, and get references to any command or state interface you need.

        :param command_interfaces: A collection of Interfaces used to send messages to hardware. Get any command
        interfaces you need from this, then store them in member variables.
        :param state_interfaces: A collection of Interfaces containing the current state of the robot. Get any state
        interfaces you need from this, then store them in member variables.
        :returns: None or True if configured successfully. False otherwise.
        """
        # TODO: Possibly split into multiple methods if this becomes too long.

        # Update params
        self.ip: str = self.get_parameter("ip").value
        self.port: int = self.get_parameter("port").value
        self.username: str = self.get_parameter("username").value
        self.password: str = self.get_parameter("password").value
        self.req_timeout: int = self.get_parameter("req_timeout").value

        # Get command interfaces
        self.pantilt_velo_cmd = command_interfaces[f"{self.name}/pan_tilt_velocity"]
        self.zoom_velo_cmd = command_interfaces[f"{self.name}/zoom_velocity"]

        # Validate command interface configuration
        if not self.pantilt_velo_cmd:
            self.logger.warn(f"IP camera '{self.name}' does not have configured command interface: '{self.name}/pan_tilt_velocity'")
        if not self.zoom_velo_cmd:
            self.logger.warn(f"IP camera '{self.name}' does not have configured command interface: '{self.name}/zoom_velocity'")

        # Connect to camera
        # TODO: Add more description
        self.logger.info(f"Connecting to camera...")

        self.cam = ONVIFClient(
            host=self.ip,
            port=self.port,
            username=self.username,
            password=self.password,
            timeout=self.req_timeout
        )

        try:
            profiles = self.cam.media().GetProfiles()

            if not profiles:
                self.logger.error(f"Cannot use PTZ: IP camera '{self.name}' as no media profiles are configured.")
                # Possible future improvement: create a media profile using media().CreateProfile.
                # This may be involved to do (and I haven't investigated thoroughly), so I have not implemented it yet.
                return False

            profile = profiles[0]

            if not profile.PTZConfiguration:
                # Possible future improvement: AddPTZConfiguration, or pick the most optimal profile instead of first
                self.logger.error(f"Cannot use PTZ: profile '{profile.Name}' used does not have a PTZ configuration.")
                return False

            self.media_profile_token = profile.token  # Needed for ptz calls
            self.ptz = self.cam.ptz()

            # Verify PTZ capabilities
            ptz_node = self.ptz.GetNode(profile.PTZConfiguration.NodeToken)
            pan_tilt_supported: bool = True

            supported_pt_velo_spaces: list[dict] = getattr(ptz_node.SupportedPTZSpaces, "ContinuousPanTiltVelocitySpace", [])
            supported_zoom_velo_spaces: list[dict] = getattr(ptz_node.SupportedPTZSpaces, "ContinuousZoomVelocitySpace", [])

            self.pantilt_velo_space_uri = get_velocity_generic_space_uri(supported_pt_velo_spaces)
            self.zoom_velo_space_uri = get_velocity_generic_space_uri(supported_zoom_velo_spaces)

            if not self.pantilt_velo_space_uri:
                self.logger.warn(f"IP camera '{self.name}' does not support continuous pan and tilt using "
                                 "VelocityGenericSpace. Pan and tilt operations on this node will **not work**.")
                pan_tilt_supported = False

            if not self.zoom_velo_space_uri:
                self.logger.warn(f"IP camera '{self.name}' does not support continuous zoom using VelocityGenericSpace."
                                 " Zoom operations on this node will **not work**.")

                # Error out if both pantilt and zoom are not supported
                if not pan_tilt_supported:
                    self.logger.error(f"Cannot use PTZ: IP camera '{self.name}' does not support continuous pan, tilt and zoom.")
                    return False

            return True
        except ONVIFOperationException as e:
            self.logger.error(str(e))
            return False

    def stop_pan_tilt(self):
        """
        Sends a stop request to all pan and tilt movements.

        Note that this also sets the value of the pan_tilt_velocity command interface to [0, 0].
        """
        if not self.media_profile_token:
            return

        self.logger.debug(f"Sending stop PT request")
        self.ptz.Stop(self.media_profile_token, PanTilt=True, Zoom=False)
        self.last_pantilt_velo = [0, 0]
        self.pantilt_velo_cmd.value = [0, 0]

    def stop_zoom(self):
        """
        Sends a stop request to all zoom movements.

        Note that this also sets the value of the zoom_velocity command interface to 0.
        """
        if not self.media_profile_token:
            return

        self.logger.debug(f"Sending stop zoom request")
        self.ptz.Stop(self.media_profile_token, PanTilt=False, Zoom=True)
        self.last_zoom_velo = 0
        self.zoom_velo_cmd.value = 0

    def on_read(self, now: float, period: float):
        """
        Called to read values from hardware, and put them into stored state interfaces.
        :param now: The current time, in seconds
        :param period: The time elapsed since the last update, in seconds.
        """
        pass

    def on_write(self, now: float, period: float):
        """
        Called to write to hardware using values stored in command interfaces.
        :param now: The current time, in seconds
        :param period: The time elapsed since the last update, in seconds.
        """
        if not self.media_profile_token:
            return

        # Handle panning and tilting
        if self.pantilt_velo_space_uri and self.pantilt_velo_cmd and len(self.pantilt_velo_cmd.value) == 2:
            clamped_pantilt_velo: list[float | int] = clamp(self.pantilt_velo_cmd.value, -1, 1)

            if clamped_pantilt_velo != self.last_pantilt_velo:
                try:
                    self.logger.debug(f"Got PT velo: {self.pantilt_velo_cmd.value}, setting {clamped_pantilt_velo}")

                    self.ptz.ContinuousMove(self.media_profile_token, {
                        'PanTilt': {
                            'x': clamped_pantilt_velo[0],
                            'y': clamped_pantilt_velo[1],
                            'space': self.pantilt_velo_space_uri
                        }
                    })

                    self.last_pantilt_velo = clamped_pantilt_velo
                except ONVIFOperationException as e:
                    self.logger.error(f"Setting PT velocity to {clamped_pantilt_velo} failed: {e}")
                    self.last_pantilt_velo = []  # Trigger a retry

        # Handle zoom
        if self.zoom_velo_space_uri and self.zoom_velo_cmd:
            clamped_zoom_velo: float | int = clamp([self.zoom_velo_cmd.value], -1, 1)[0]

            if clamped_zoom_velo != self.last_zoom_velo:
                try:
                    self.logger.debug(f"Got Zoom velo: {self.zoom_velo_cmd.value}, setting {clamped_zoom_velo}")

                    self.ptz.ContinuousMove(self.media_profile_token, {
                        'Zoom': {
                            'x': clamped_zoom_velo,
                            'space': self.zoom_velo_space_uri
                        }
                    })

                    self.last_zoom_velo = clamped_zoom_velo
                except ONVIFOperationException as e:
                    self.logger.error(f"Setting zoom velocity to {clamped_zoom_velo} failed: {e}")
                    self.last_zoom_velo = -2  # Trigger a retry

