'''
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
Monash Nova Rover Team

Can Sleuth / Simulator

Helper functions for creating all devices in payloads/
systems.
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
EDITED BY: Orlando Chamberlain, Nageeb Moin
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
'''

import random
import os

from can_sleuth.devices import blcmd
from can_sleuth.devices import blcmd_emulator
from can_sleuth.devices import sensor_emulator

from can_sleuth.devices import led as LED #gotta rename some things
from can_sleuth.devices import battery
from can_sleuth.devices import battery_emulator
from can_sleuth.devices import qcmd_tracer
from can_sleuth.devices import qcmd_emulator
from can_sleuth.devices import bb_science_tracer

def assert_vcan(interface):
    if not os.path.isdir(f"/sys/devices/virtual/net/{interface}"):
        raise ValueError(f"{interface} is not a virtual device, refusing to emulate.")


# Interface specifies the bus (usually a canbus) that the system/payload is connected to,
# emulate indicates if in addition to tracing the state of the system/payload, if we should
# also be emulating the system/payload itself.

def taipan_spherical(interface="can1", emulate=False):
    """The Taipan Arm Payload with its exciting four bar linkage and spherical wrist.
    """
    devices = [
            blcmd.BLCMD(f"J{x}", x, interface, multiturn=True) for x in range(1,6+1)
            ]

    if emulate:
        assert_vcan(interface)
        devices += [
            blcmd_emulator.BLCMDEmulator(f"J{x}", x, interface, multiturn=True) for x in range(1,6+1)
            ]

    return devices

def drive25_26(interface="can0", emulate=False):
    """
    "I drive" - Ken Carson Jr from the Barbie movie

    I don't think chassis has a cool name for this, they just call every drive iteration
    "new drive".
    """
    names = {
            0x1: "FLD",
            0x2: "BLD",
            0x3: "BRD",
            0x4: "FRD",
            0x5: "FLP",
            0x6: "BLP",
            0x7: "BRP",
            0x8: "FRP"
            }

    devices = []

    devices.append(battery.Battery(interface=interface))

    devices.extend(led(interface=interface, emulate=emulate))

    for id_ in names.keys():
        devices.append(blcmd.BLCMD(names[id_], id_, interface))
    if emulate:
        assert_vcan(interface)
        for id_ in names.keys():
            hasResolver = names[id_][2] == "P" # only pivots have resolvers/abcoder
            devices.append(blcmd_emulator.BLCMDEmulator(names[id_], id_, interface, hasResolver=hasResolver))

        devices.append(battery_emulator.BatteryEmulator(interface=interface))
    return devices

def led(interface = "can0", emulate=False):
    devices = [LED.LEDStrip("led", interface)]
    return devices

def excavation_construction25_26(interface="can0", emulate=False):
    """The Excavation and Construction payload, driven by a single QCMD.

    Motor CAN IDs are as per section 4.1.1 of the ARCh 2026 CAN Bus Reference Sheet.
    """
    motorNames = {
            0x0D1: "bucket",
            0x0C1: "arms",
            0x0D2: "forklift",
            0x0C2: "spare",
            }

    devices = [qcmd_tracer.QCMD("E&C QCMD", interface, motorNames)]

    if emulate:
        assert_vcan(interface)
        devices.append(qcmd_emulator.QCMDEmulator("E&C QCMD (emu)", interface, motorNames))

    return devices

def science25_26(interface="can1", emulate=False):
    """The Space Resources (science) payload.

    BB Science Board CAN IDs are as per section 5.2 of the ARCh 2026 CAN Bus Reference Sheet.
    """
    devices = [bb_science_tracer.BBScienceBoard("SR BB board", interface)]

    if emulate:
        canId = 0x4FF

        def update_function(state:int) -> int:
            """
                Randomly generates current sensor data
            """
            #generate random signed integer between 0x7FFF - 0x80000 (-32767, 32767)
            return random.randint(-32767, 32767)

        assert_vcan(interface)
        currentSensor = sensor_emulator.SensorEmulator("current sensor_emulator", canId, interface, "current", "amps", 0, update_function)
        devices.append(currentSensor)

    return devices

    

# List of everything for help message:
allSystems = {
        "drive": drive25_26,
        "taipan": taipan_spherical,
        "drive25_26": drive25_26,
        "taipan_spherical": taipan_spherical,
        "science25_26": science25_26,
        "ec25_26": excavation_construction25_26,
        "led": led
        }

