'''
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
Monash Nova Rover Team

Can Sleuth / Simulator

Quad CAN Motor Driver (QCMD) Tracer

See also: ARCh 2026 CAN Bus Reference Sheet, sections 4.1 and 5.3

~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
EDITED BY: Nageeb Moin
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
'''

import struct
from typing import Dict, Optional

import jcan

from . import candevice


def decodeControl(data: bytes) -> Optional[int]:
    """Decode a motor control (speed) payload.

    :param data: the CAN frame payload
    :return: the signed control value (-0x8000 to 0x7FFF), or None if the payload is too short
    """
    if len(data) < 2:
        return None
    (controlValue,) = struct.unpack(">h", data[:2])
    return controlValue


def decodeCurrentLimit(data: bytes) -> Optional[int]:
    """Decode a motor current limit payload.

    :param data: the CAN frame payload
    :return: the current limit (only 7 bits are used, so 0x7F is the maximum), or None if the payload is empty
    """
    if len(data) < 1:
        return None
    return data[0]


def validateMotorIds(motorNames: Dict[int, str]):
    """Check that every motor control CAN ID ends in 1 or 2 (motor 1 or motor 2 of a microcontroller).

    :param motorNames: dictionary of motor control CAN ID: motor name
    :raises ValueError: if a CAN ID is not a motor control ID
    """
    for controlId in motorNames:
        motorNumber = controlId & 0xF # The last hex digit of the CAN ID is the motor number (1 or 2)
        if motorNumber not in (1, 2):
            raise ValueError(f"QCMD motor CAN ID {controlId:#05x} must end in 1 or 2")


class QCMD(candevice.CanDevice):
    """QCMD Tracer, shows the commands sent from the Jetson to one QCMD board.

    A QCMD board has two microcontrollers, and each one drives two motors. Each
    microcontroller has its own ID (written as $ below), so the CAN IDs are:

        0x0$1   Motor 1 control         int16, big endian (sign is direction, magnitude is speed)
        0x0$2   Motor 2 control         int16, big endian
        0x0$3   Motor 1 current limit   uint8, 7 bits used (0x7F is the maximum)
        0x0$4   Motor 2 current limit   uint8, 7 bits used

    The QCMD does not send any telemetry back, so we only trace the commands.
    """

    # Offset from a motor's control CAN ID to its current limit CAN ID
    # (0x0$1 -> 0x0$3 and 0x0$2 -> 0x0$4)
    CURRENT_LIMIT_ID_OFFSET = 2

    MAX_CONTROL_VALUE = 0x7FFF
    MAX_CURRENT_LIMIT = 0x7F

    # The motor supply voltage. A control value of 0x7FFF outputs roughly this voltage
    # (from the QCMD output voltage table in the reference sheet).
    SUPPLY_VOLTAGE = 31.0

    def __init__(self, name: str, interface: str, motorNames: Dict[int, str]):
        """Create the QCMD sniffer

        :param name: display name of the QCMD board, e.g. "E&C QCMD"
        :param interface: the name of the canbus this QCMD is on, e.g. "can0"
        :param motorNames: dictionary of motor control CAN ID: motor name, e.g.
            {0x0D1: "bucket", 0x0C1: "arms"}. The control CAN ID must end in 1 or 2.
        """
        validateMotorIds(motorNames)

        # Listen to the control and current limit messages for every motor
        canIdList = []
        for controlId in motorNames:
            canIdList.append(controlId)
            canIdList.append(controlId + QCMD.CURRENT_LIMIT_ID_OFFSET)

        # No telemetry, so we can never know if the QCMD is alive. Always show it as connected.
        super().__init__(name, interface, canIdList=canIdList, aliveTimeout=-1)
        self.showLastFrame()

        # Lookup tables from CAN ID to the attribute that displays it
        self._controlAttrs = {}
        self._currentLimitAttrs = {}

        for controlId, motorName in motorNames.items():
            currentLimitId = controlId + QCMD.CURRENT_LIMIT_ID_OFFSET # The CAN ID for the current limit message is offset from the control message

            self._controlAttrs[controlId] = self.registerAttr(motorName, "-", 16)
            self._currentLimitAttrs[currentLimitId] = self.registerAttr(f"{motorName} limit", "-", 14)

            self.addCallback(controlId, self._controlCb)
            self.addCallback(currentLimitId, self._currentLimitCb)

    def _controlCb(self, frame: jcan.Frame):
        """Process a motor control (speed) command from the Jetson"""
        attr = self._controlAttrs[frame.id]
        data = bytes(frame.data)
        attr.raw = "0x" + data.hex()

        controlValue = decodeControl(data)
        if controlValue is None:
            attr.value = "bad length"
            attr.priority = self.Attribute.Priority.ERROR
            return

        effortFraction = controlValue / QCMD.MAX_CONTROL_VALUE
        outputVoltage = effortFraction * QCMD.SUPPLY_VOLTAGE

        attr.value = f"{effortFraction * 100:+.1f}% ({outputVoltage:+.1f}V)"
        attr.priority = self.Attribute.Priority.INFO

    def _currentLimitCb(self, frame: jcan.Frame):
        """Process a motor current limit command from the Jetson"""
        attr = self._currentLimitAttrs[frame.id]
        data = bytes(frame.data)
        attr.raw = "0x" + data.hex()

        currentLimit = decodeCurrentLimit(data)
        if currentLimit is None:
            attr.value = "bad length"
            attr.priority = self.Attribute.Priority.ERROR
            return

        limitPercent = currentLimit / QCMD.MAX_CURRENT_LIMIT * 100

        attr.value = f"{currentLimit}/{QCMD.MAX_CURRENT_LIMIT} ({limitPercent:.0f}%)"

        # Only 7 bits are used, so anything above 0x7F is probably a mistake
        if currentLimit > QCMD.MAX_CURRENT_LIMIT:
            attr.priority = self.Attribute.Priority.WARN
        else:
            attr.priority = self.Attribute.Priority.INFO

    def update(self):
        pass
