'''
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
Monash Nova Rover Team

Can Sleuth / Simulator

Brick & Butter Science Board Tracer

See also: ARCh 2026 CAN Bus Reference Sheet, sections 5.2 and 5.3

~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
EDITED BY: Nageeb Moin
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
'''

import struct
from enum import Enum
from typing import Dict, Optional

import jcan

from . import candevice


class PortType(Enum):
    """The kind of output on a BB board port, which decides how its command payload is decoded."""
    POSITIONAL_SERVO = "positional servo"   # uint8, 0x00 = 0 degrees, 0xFF = max angle
    CONTINUOUS_SERVO = "continuous servo"   # int8, sign is direction, magnitude is effort
    DC_MOTOR = "DC motor"                   # int8, same format as a continuous servo
    STEPPER = "stepper"                     # int8, sign is direction, magnitude is step count


# The output port each command CAN ID drives, and what kind of output it is.
# CAN IDs are from section 5.2.1 of the reference sheet.
PORT_TYPES = {
        0x0E0: PortType.POSITIONAL_SERVO,
        0x0E1: PortType.POSITIONAL_SERVO,
        0x0E2: PortType.CONTINUOUS_SERVO,
        0x0E3: PortType.CONTINUOUS_SERVO,
        0x0E4: PortType.STEPPER,
        0x0E5: PortType.STEPPER,
        0x0E6: PortType.DC_MOTOR,
        0x0E7: PortType.DC_MOTOR,
        0x0EA: PortType.POSITIONAL_SERVO,
        0x0EB: PortType.POSITIONAL_SERVO,
        }

# What each port is connected to on the Space Resources BB board (section 5.2.1).
# The BB board in the core chassis uses the same CAN IDs for different things
# (e.g. 0x0E3 is the mast electromagnet), so pass your own names for other boards.
SPACE_RESOURCES_PORT_NAMES = {
        0x0E0: "gimbal tilt",
        0x0E1: "gimbal pan",
        0x0E2: "chute",
        0x0E3: "sweeper",
        0x0E4: "arm height",
        0x0E5: "stepper 2",
        0x0E6: "DC motor 1",
        0x0E7: "DC motor 2",
        0x0EA: "arm rotation",
        0x0EB: "spare servo",
        }

# Commands with no payload, they just ask the board to do something
START_TOF_THERMISTOR_ID = 0x0E8
RUN_NIR_MEASUREMENT_ID = 0x0E9

# Telemetry sent from the BB board to the Jetson
THERMISTOR_TOF_TELEMETRY_ID = 0x4E1
NIR_TELEMETRY_ID = 0x4E2

# {uint16_t temps_kelvin[0], uint16_t temps_kelvin[1], uint16_t tof_mm, uint8_t tof_error}
# Big endian, matching how the science ROS nodes decode it.
THERMISTOR_TOF_FORMAT = ">HHHB"

# {uint32_t PD1_diff, uint32_t PD2_diff}
NIR_FORMAT = ">II"

KELVIN_TO_CELSIUS_OFFSET = 273.15

MAX_POSITIONAL_VALUE = 0xFF

# Section 5.2.1 says positional servos cover "0-360", but the conversion table in
# section 5.3 maps 0xFF to 180 degrees, so we go with the table.
MAX_SERVO_ANGLE = 180

# Effort is symmetric (-127 to 127), so 0x80 (-128) should never be sent
MAX_EFFORT_VALUE = 0x7F


def decodePositionalServo(data: bytes) -> Optional[float]:
    """Decode a positional servo command into an angle.

    :param data: the CAN frame payload
    :return: the angle in degrees, or None if the payload is empty
    """
    if len(data) < 1:
        return None
    angleFraction = data[0] / MAX_POSITIONAL_VALUE
    return angleFraction * MAX_SERVO_ANGLE


def decodeSignedByte(data: bytes) -> Optional[int]:
    """Decode an int8 command, used by continuous servos, DC motors and steppers.

    :param data: the CAN frame payload
    :return: the signed value (-128 to 127), or None if the payload is empty
    """
    if len(data) < 1:
        return None
    (value,) = struct.unpack(">b", data[:1])
    return value


def formatTemperature(kelvin: int) -> str:
    """Show a thermistor reading in both Kelvin (as sent) and Celsius (easier to read)."""
    celsius = kelvin - KELVIN_TO_CELSIUS_OFFSET
    return f"{kelvin} K ({celsius:.1f} C)"


class BBScienceBoard(candevice.CanDevice):
    """Brick & Butter (BB) Science Board Tracer, shows the commands sent from the Jetson
    to a BB board and the sensor telemetry it sends back.

    Commands from the Jetson (one byte each, unless noted):

        0x0E0, 0x0E1, 0x0EA, 0x0EB   Positional servo   uint8, 0x00 = 0 degrees, 0xFF = max angle
        0x0E2, 0x0E3                 Continuous servo   int8, 0x7F = +100% effort, 0x81 = -100% effort
        0x0E4, 0x0E5                 Stepper motor      int8, number of steps to move (-128 to 127)
        0x0E6, 0x0E7                 12V DC motor       int8, same as a continuous servo
        0x0E8                        Start/restart the TOF sensor and thermistors (no payload)
        0x0E9                        Take one NIR measurement (no payload)

    Telemetry to the Jetson:

        0x4E1   uint16 thermistor 1 (K), uint16 thermistor 2 (K), uint16 TOF distance (mm), uint8 TOF error
        0x4E2   uint32 photodiode 1 difference, uint32 photodiode 2 difference

    The board only sends telemetry once the TOF/thermistors have been started (0x0E8),
    so it shows as disconnected until then.
    """

    # The BB board sends thermistor/TOF telemetry continuously once started.
    # If we have not heard from it in this many seconds, show it as disconnected.
    ALIVE_TIMEOUT = 1

    def __init__(self, name: str, interface: str, portNames: Optional[Dict[int, str]] = None):
        """Create the BB Science Board sniffer

        :param name: display name of the board, e.g. "SR BB board"
        :param interface: the name of the canbus this board is on, e.g. "can1"
        :param portNames: dictionary of command CAN ID: what the port is connected to, e.g.
            {0x0E3: "sweeper"}. Defaults to the Space Resources board. Ports left out are not shown.
        """
        if portNames is None:
            portNames = SPACE_RESOURCES_PORT_NAMES

        for canId in portNames:
            if canId not in PORT_TYPES:
                raise ValueError(f"{canId:#05x} is not a BB board output port CAN ID")

        canIdList = list(portNames) + [
                START_TOF_THERMISTOR_ID,
                RUN_NIR_MEASUREMENT_ID,
                THERMISTOR_TOF_TELEMETRY_ID,
                NIR_TELEMETRY_ID,
                ]

        super().__init__(name, interface, canIdList=canIdList, aliveTimeout=BBScienceBoard.ALIVE_TIMEOUT)
        self.showLastFrame()

        # Output ports (commands from the Jetson)
        self._portAttrs = {}
        for canId, portName in portNames.items():
            self._portAttrs[canId] = self.registerAttr(portName, "-", 16)
            self.addCallback(canId, self._portCommandCb)

        # Measurement requests (commands from the Jetson with no payload)
        self._tofStartCount = 0
        self._nirRequestCount = 0
        self._tofStartAttr = self.registerAttr("TOF/temp start", "-", 8)
        self._nirRequestAttr = self.registerAttr("NIR request", "-", 8)
        self.addCallback(START_TOF_THERMISTOR_ID, self._startTofThermistorCb)
        self.addCallback(RUN_NIR_MEASUREMENT_ID, self._runNirMeasurementCb)

        # Sensor telemetry (from the BB board)
        self._thermistor1Attr = self.registerAttr("thermistor 1", "-", 18)
        self._thermistor2Attr = self.registerAttr("thermistor 2", "-", 18)
        self._tofDistanceAttr = self.registerAttr("TOF distance", "-", 6, units="mm")
        self._tofErrorAttr = self.registerAttr("TOF error", "-", 8)
        self._nirPhotodiode1Attr = self.registerAttr("NIR PD1", "-", 10)
        self._nirPhotodiode2Attr = self.registerAttr("NIR PD2", "-", 10)
        self.addCallback(THERMISTOR_TOF_TELEMETRY_ID, self._thermistorTofCb)
        self.addCallback(NIR_TELEMETRY_ID, self._nirCb)

    def _portCommandCb(self, frame: jcan.Frame):
        """Process a servo, stepper or DC motor command from the Jetson"""
        attr = self._portAttrs[frame.id]
        data = bytes(frame.data)
        attr.raw = "0x" + data.hex()

        portType = PORT_TYPES[frame.id]

        if portType == PortType.POSITIONAL_SERVO:
            angle = decodePositionalServo(data)
            if angle is None:
                self._showBadLength(attr)
                return
            attr.value = f"{angle:.0f} deg"
            attr.priority = self.Attribute.Priority.INFO
            return

        value = decodeSignedByte(data)
        if value is None:
            self._showBadLength(attr)
            return

        if portType == PortType.STEPPER:
            attr.value = f"{value:+d} steps"
            attr.priority = self.Attribute.Priority.INFO
            return

        # Continuous servos and DC motors are effort controlled
        effortPercent = value / MAX_EFFORT_VALUE * 100
        attr.value = f"{effortPercent:+.0f}% effort"

        # 0x80 (-128) is outside the -127 to 127 effort range, so it is probably a mistake
        if abs(value) > MAX_EFFORT_VALUE:
            attr.priority = self.Attribute.Priority.WARN
        else:
            attr.priority = self.Attribute.Priority.INFO

    def _startTofThermistorCb(self, frame: jcan.Frame):
        """Count the requests from the Jetson to start/restart the TOF sensor and thermistors"""
        self._tofStartCount += 1
        self._tofStartAttr.raw = "0x" + bytes(frame.data).hex()
        self._tofStartAttr.value = f"sent x{self._tofStartCount}"

    def _runNirMeasurementCb(self, frame: jcan.Frame):
        """Count the requests from the Jetson to take a NIR measurement"""
        self._nirRequestCount += 1
        self._nirRequestAttr.raw = "0x" + bytes(frame.data).hex()
        self._nirRequestAttr.value = f"sent x{self._nirRequestCount}"

    def _thermistorTofCb(self, frame: jcan.Frame):
        """Process the thermistor and TOF telemetry from the BB board"""
        self.alive()
        data = bytes(frame.data)
        rawHex = "0x" + data.hex()

        telemetryAttrs = (self._thermistor1Attr, self._thermistor2Attr, self._tofDistanceAttr, self._tofErrorAttr)
        for attr in telemetryAttrs:
            attr.raw = rawHex

        if len(data) < struct.calcsize(THERMISTOR_TOF_FORMAT):
            for attr in telemetryAttrs:
                self._showBadLength(attr)
            return

        thermistor1Kelvin, thermistor2Kelvin, tofDistanceMm, tofError = struct.unpack(
                THERMISTOR_TOF_FORMAT, data[:struct.calcsize(THERMISTOR_TOF_FORMAT)])

        self._thermistor1Attr.value = formatTemperature(thermistor1Kelvin)
        self._thermistor1Attr.priority = self.Attribute.Priority.INFO

        self._thermistor2Attr.value = formatTemperature(thermistor2Kelvin)
        self._thermistor2Attr.priority = self.Attribute.Priority.INFO

        self._tofDistanceAttr.value = str(tofDistanceMm)
        self._tofDistanceAttr.priority = self.Attribute.Priority.INFO

        # The reference sheet does not list the TOF error codes, so just show the number
        if tofError == 0:
            self._tofErrorAttr.value = "none"
            self._tofErrorAttr.priority = self.Attribute.Priority.INFO
        else:
            self._tofErrorAttr.value = f"code {tofError}"
            self._tofErrorAttr.priority = self.Attribute.Priority.WARN

    def _nirCb(self, frame: jcan.Frame):
        """Process a NIR measurement from the BB board"""
        self.alive()
        data = bytes(frame.data)
        rawHex = "0x" + data.hex()

        self._nirPhotodiode1Attr.raw = rawHex
        self._nirPhotodiode2Attr.raw = rawHex

        if len(data) < struct.calcsize(NIR_FORMAT):
            self._showBadLength(self._nirPhotodiode1Attr)
            self._showBadLength(self._nirPhotodiode2Attr)
            return

        photodiode1Diff, photodiode2Diff = struct.unpack(NIR_FORMAT, data[:struct.calcsize(NIR_FORMAT)])

        self._nirPhotodiode1Attr.value = str(photodiode1Diff)
        self._nirPhotodiode1Attr.priority = self.Attribute.Priority.INFO

        self._nirPhotodiode2Attr.value = str(photodiode2Diff)
        self._nirPhotodiode2Attr.priority = self.Attribute.Priority.INFO

    def _showBadLength(self, attr):
        """Flag an attribute whose CAN frame was too short to decode"""
        attr.value = "bad length"
        attr.priority = self.Attribute.Priority.ERROR

    def update(self):
        pass
