#!/usr/bin/env python3
"""
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
Purpose: Track voltage and current status for ARCh power usage task
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
NODE: battery_state
TOPICS:
  - /battery_state          [nova_interfaces/msg/BatteryStatus] [Published]
  - /battery_test_input     [nova_interfaces/msg/BatteryStatus] [Subscribed, test mode only]
SERVICES:
	- service: None
ACTIONS: None
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
PACKAGE:        electronics
AUTHOR(S):      Danielle Rosenthal
CREATION:       11/12/2025
EDITED:         11/12/2025
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
to run with parameter file:
$ ~/Builds/<build name>/bin/ros2 run electronics battery_state.py --ros-args --params-file ~/nova/src/ros/rover/nova_bringup/params/battery_state.yaml

to run with test mode:
    in one terminal, run: ~/Builds/active/bin/ros2 run electronics battery_state.py --ros-args -p hardware.battery_hw.test_mode:=true
                          will not run unless built first.
    in another terminal, run: ~/Builds/active/bin/ros2 run electronics test_battery.py --ros-args -p voltage:=29.6 -p current:=0.0

    to monitor msgs run: ~/Builds/active/bin/ros2 topic echo /battery_test_input
                         ~/Builds/active/bin/ros2 topic echo /battery_state

"""

import rclpy
from rclpy.node import Node, ParameterDescriptor
from nova_interfaces.msg import BatteryStatus
from python_control2 import PythonControl, Controller, Contexts, InterfaceCollection, Interface, HardwareInterface
import math
import jcan

class BatteryStateController(Controller):
    
    INITIAL_CHARGE_PARAM = "initial_charge"      # Initial battery charge (Ah)
    
    def __init__(self, contexts: Contexts):
        super().__init__(contexts)

        # Message Type, Topic Name, Quality of Service 
        self.publisher_battery_state = self.node.create_publisher(BatteryStatus, '/battery_state', 10)

        self.voltage_state = None
        self.current_state = None
        self.charge_state = None  
        self.percentage_state = None

        self.capacity = 8.0 #Ah

        self.initial_charge = self.node.declare_parameter(self.INITIAL_CHARGE_PARAM, 8.0).value
        self.logger.info("BatteryStateController started.")

    def on_configure(self, command_interfaces, state_interfaces):
        self.voltage_state = state_interfaces["battery/voltage"]
        self.current_state = state_interfaces["battery/current"]

        #Assume charge state is equal to capacity state
        #TODO: This is a temporary solution until we can get charge state from the battery pack
        if self.charge_state is None:
            self.charge_state = self.initial_charge
        
        self.logger.info("Getting state of current and voltage")
        return True

    def on_update(self, now, period):
        """ 
        Purpose:    Publishes most recent battery voltage and current to /nova_interfaces/BatteryStatus.msg
                    Calculate charge using Coulomb's Counting
        """
        #BatteryState here is the ROS2 publisher node
        msg = BatteryStatus()

        self.update_charge(period)

        if math.isnan(self.voltage_state.value) or math.isnan(self.current_state.value):
            msg.voltage = float('nan')      #TODO: Ros msg has voltage as mandatory.
            msg.current = float('nan')
        else:
            msg.voltage = self.voltage_state.value
            msg.current = self.current_state.value
            
        msg.charge = self.charge_state
        msg.percentage = self.percentage_state

        msg.header.stamp = self.node.get_clock().now().to_msg()

        self.publisher_battery_state.publish(msg)

        self.logger.info(f"Period: {period}, type: {type(period)}")

    def update_charge(self, period):
        """
        Purpose:    Updates the charge state and calculates the percentage of the battery 
                    using Coulomb's Counting method
        """
        if not math.isnan(self.current_state.value):

            seconds = period

            # Convert current from Amps to Coulombs
            current_coulombs = self.current_state.value * seconds

            # Update charge state 
            self.charge_state += current_coulombs / 3600.0 # Convert to Charge
            
            # Ensure charge state does not go below 0 or above its capacity
            self.charge_state = max(0.0, min(self.capacity, self.charge_state))

            self.percentage_state = (self.charge_state / self.capacity) * 100.0

class BatteryStateHardware(HardwareInterface):
    CANID_PARAM = "voltage_current_canid"
    def __init__(self, contexts: Contexts):
        super().__init__(contexts)
        self.logger.info(f"Hardware interface initialised")
        self.bus = None

        self.voltage = float('nan')
        self.current = float('nan')
        self.declare_parameter(self.CANID_PARAM, 0x4B2)  #Was 4B0

        self.test_mode = False
        self.test_subscription = None

    def on_configure(self, command_interfaces: InterfaceCollection, state_interfaces: InterfaceCollection):
        self.voltage_state = state_interfaces["battery/voltage"]
        self.current_state = state_interfaces["battery/current"]

        self.test_mode = self.get_parameter("test_mode").value

        if self.test_mode:
            self.logger.info("Battery hardware running in TEST mode")

            #subscribe to the /battery_test_input topic to receive test data
            self.test_subscription = self.node.create_subscription(
                BatteryStatus,
                "/battery_test_input",
                self.test_callback,
                10
            )

        else:
            self.bus = self.contexts.get(jcan.Bus)
            can_id = self.get_parameter(self.CANID_PARAM).value
            self.logger.info(f"Checking {can_id:X}")
            self.bus.add_callback(can_id, self.get_battery_frame)

    def on_read(self, now, period):
        pass

    def test_callback(self, msg):
        self.voltage_state.value = msg.voltage
        self.current_state.value = msg.current
        self.logger.debug(f"Test mode: Received voltage {msg.voltage} V and current {msg.current} A from /battery_state topic.")

    def get_battery_frame(self, frame):
        """
        Data format and CANID can be found in https://www.notion.so/MNR-CANBUS-Standards-9dc47508ed3e4dfda2aa9ae97fe1ad54, 
        section: CAN 0 (BLCMDs, LED-Strip, Gimbal CAM, Battery Unit)

        Used for bus.add_callback in on_configure, 
        filters out pack's voltage and current from CanID 0x4B2. 
        
        Converts current(centiamps) & voltage(mV) received from CAN 
        into voltage and amps to be used for the BatteryState publisher.
        """
        self.logger.debug(f"Received data: {frame.data} from: {frame.id:X}")
        current = int.from_bytes(frame.data[0:2], 'big', signed=True) 
        voltage = int.from_bytes(frame.data[2:4], 'big', signed=False) 

        self.parsed_current = current/100.0
        self.parsed_voltage = voltage/1000.0
        self.voltage_state.value = self.parsed_voltage
        self.current_state.value = self.parsed_current
        self.logger.debug(f"current (A): {self.parsed_current}, voltage (V): {self.parsed_voltage}")

    def on_write(self, now, period):
        pass


if __name__ == '__main__':
    print("Setting up!")
    rclpy.init()

    node = Node("battery_state")

    #declare test_mode parameter (to be used in hardware) to determine if we are running in test mode or not
    test_mode = node.declare_parameter("hardware.battery_hw.test_mode", False).value

    builder = (
        PythonControl(node, update_rate=5, can_bus="can0")
        .with_hardware("battery_hw", BatteryStateHardware)
        .with_controller("battery_controller", BatteryStateController)
    )

    if not test_mode:
        builder.with_jcan()

    builder.spin()