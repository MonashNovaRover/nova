'''
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
Monash Nova Rover Team

Can Sleuth / Simulator

Quad CAN Motor Driver (QCMD) Emulator

See also: ARCh 2026 CAN Bus Reference Sheet, sections 4.1 and 5.3

~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
EDITED BY: Nageeb Moin
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
'''

import time
from dataclasses import dataclass
from typing import Dict

import jcan

from . import candevice
from .qcmd_tracer import QCMD, decodeControl, decodeCurrentLimit, validateMotorIds


@dataclass
class EmulatedMotor:
    """The state of one motor port on an emulated QCMD"""
    name: str
    commandedEffort: float = 0.0          # -1.0 to 1.0, from the last control frame
    currentLimit: int = QCMD.MAX_CURRENT_LIMIT # assumed power-on default (maximum)
    lastCommandTime: float = -1           # time.time() of the last control frame, -1 if none yet
    outputEffort: float = 0.0             # -1.0 to 1.0, what the motor is actually doing
    isLimited: bool = False               # True if the current limit is reducing the output
    isTimedOut: bool = True               # True if no control frame arrived recently


class QCMDEmulator(candevice.CanDevice):
    """QCMD Emulator, acts as one QCMD board on a virtual canbus.

    It receives the same commands as a real QCMD and shows the output each motor
    would produce, after applying the current limit and the command timeout.

    The real QCMD sends no telemetry, so this emulator does not send any CAN frames either.
    """

    # TODO: confirm with electrical that the QCMD firmware has a command timeout, and its value.
    # 0.5 s is a placeholder (same as BLCMDEmulator.command_timeout).
    COMMAND_TIMEOUT = 0.5 # seconds

    def __init__(self, name: str, interface: str, motorNames: Dict[int, str]):
        """Create the QCMD emulator

        :param name: display name of the QCMD board, e.g. "E&C QCMD (emu)"
        :param interface: the name of the (virtual) canbus to use, e.g. "vcan0"
        :param motorNames: dictionary of motor control CAN ID: motor name, e.g.
            {0x0D1: "bucket", 0x0C1: "arms"}. The control CAN ID must end in 1 or 2.
        """
        validateMotorIds(motorNames)

        # Listen to the control and current limit messages for every motor
        canIdList = []
        for controlId in motorNames:
            canIdList.append(controlId)
            canIdList.append(controlId + QCMD.CURRENT_LIMIT_ID_OFFSET)

        super().__init__(name, interface, canIdList=canIdList, aliveTimeout=-1)

        # Lookup tables from CAN ID to the motor it controls
        self._motorsByControlId = {}
        self._motorsByCurrentLimitId = {}
        # Each motor's displayed attribute, so we can change its priority
        self._outputAttrs = {}

        for controlId, motorName in motorNames.items():
            currentLimitId = controlId + QCMD.CURRENT_LIMIT_ID_OFFSET
            motor = EmulatedMotor(motorName)

            self._motorsByControlId[controlId] = motor
            self._motorsByCurrentLimitId[currentLimitId] = motor

            self.addCallback(controlId, self._controlCb)
            self.addCallback(currentLimitId, self._currentLimitCb)

            # Bind motor as a default argument so each lambda gets its own motor
            self._outputAttrs[controlId] = self.registerAttr(
                    f"{motorName} out", lambda motor=motor: self._formatOutput(motor), 17
                    )

    def _controlCb(self, frame: jcan.Frame):
        """Process a motor control (speed) command from the Jetson"""
        controlValue = decodeControl(bytes(frame.data))
        if controlValue is None:
            return # bad frame, ignored (the tracer shows it as "bad length")

        motor = self._motorsByControlId[frame.id]
        motor.commandedEffort = controlValue / QCMD.MAX_CONTROL_VALUE
        motor.lastCommandTime = time.time()

    def _currentLimitCb(self, frame: jcan.Frame):
        """Process a motor current limit command from the Jetson"""
        currentLimit = decodeCurrentLimit(bytes(frame.data))
        if currentLimit is None:
            return # bad frame, ignored (the tracer shows it as "bad length")

        motor = self._motorsByCurrentLimitId[frame.id]
        # The firmware only uses 7 bits, so anything above 0x7F is treated as the maximum
        motor.currentLimit = min(currentLimit, QCMD.MAX_CURRENT_LIMIT)

    def _updateMotorOutput(self, motor: EmulatedMotor):
        """Work out what the motor is actually doing from its last commands"""
        commandAge = time.time() - motor.lastCommandTime
        motor.isTimedOut = motor.lastCommandTime < 0 or commandAge > QCMDEmulator.COMMAND_TIMEOUT

        if motor.isTimedOut:
            motor.outputEffort = 0.0
            motor.isLimited = False
            return

        # Approximation: the real firmware limits current, here we just cap the effort
        maxEffort = motor.currentLimit / QCMD.MAX_CURRENT_LIMIT
        motor.isLimited = abs(motor.commandedEffort) > maxEffort

        if motor.isLimited:
            direction = 1 if motor.commandedEffort > 0 else -1
            motor.outputEffort = direction * maxEffort
        else:
            motor.outputEffort = motor.commandedEffort

    def _formatOutput(self, motor: EmulatedMotor) -> str:
        """Human readable output of a motor, for display"""
        if motor.lastCommandTime < 0:
            return "STOPPED (no cmd)"
        if motor.isTimedOut:
            return "STOPPED (timeout)"

        text = f"{motor.outputEffort * 100:+.1f}%"
        if motor.isLimited:
            text += " (limited)"
        return text

    def spin(self):
        """Process any new commands and update each motor's output"""
        super().spin()

        for controlId, motor in self._motorsByControlId.items():
            self._updateMotorOutput(motor)

            if motor.isLimited:
                self._outputAttrs[controlId].priority = self.Attribute.Priority.WARN
            else:
                self._outputAttrs[controlId].priority = self.Attribute.Priority.INFO

    def update(self):
        pass # everything is in spin
