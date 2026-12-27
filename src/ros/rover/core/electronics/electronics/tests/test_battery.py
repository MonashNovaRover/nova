#!/usr/bin/env python3

"""
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
Monash Nova Rover Team
This script emulates battery status messages that get
published over ROS

~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
NODE: battery_tester_pub
TOPICS:
  - /battery_test_input [BatteryStatus] [Published]
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
PACKAGE: 	electronics
AUTHOR(S):	Harrison Verrios
CREATION:	26/02/2022
EDITED:		01/12/2025
EDITED BY:  Binuda Kalugalage 
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
"""


import rclpy
from rclpy.node import Node
import time, math, random, sys

from nova_interfaces.msg import BatteryStatus


# This class handles all testing of the Battery
class BatteryTest (Node):

    # Parameters
    FREQUENCY_PARAM = "frequency"           # Rate of change per second
    
    VOLTAGE_PARAM = "voltage"               # voltage of battery
    CURRENT_PARAM = "current"               # Current draw of battery

    VOLTAGE_MIN_PARAM = "voltage_min"       # Minimum voltage value
    VOLTAGE_MAX_PARAM = "voltage_max"       # Maximum voltage value
    CURRENT_MIN_PARAM = "current_min"       # Minimum current value
    CURRENT_MAX_PARAM = "current_max"       # Maximum current value

    VOLTAGE_SPEED_PARAM = "voltage_speed"         # Rate of change of voltage per second
    CURRENT_SPEED_PARAM = "current_speed"

    #VOLTAGE VALUES from: https://app.notion.com/p/Power-0f111c7f19ae4aa0a42b23bc5d48710a?source=copy_link
    FULLY_CHARGED_VOLTAGE = 33.6 
    NOMINAL_VOLTAGE = 29.6
    MINIMUM_SAFE_VOLTAGE = 26.4


    # Initialises the ROS messages and nodes
    def __init__(self):
        super().__init__('battery_tester_pub')

        # Declare parameters
        self.declare_parameter(self.FREQUENCY_PARAM, 5.0)

        self.declare_parameter(self.VOLTAGE_PARAM, self.NOMINAL_VOLTAGE)
        self.declare_parameter(self.CURRENT_PARAM, -2.0)

        self.declare_parameter(self.VOLTAGE_MIN_PARAM, self.MINIMUM_SAFE_VOLTAGE)
        self.declare_parameter(self.VOLTAGE_MAX_PARAM, self.FULLY_CHARGED_VOLTAGE)

        self.declare_parameter(self.CURRENT_MIN_PARAM, -5.0)
        self.declare_parameter(self.CURRENT_MAX_PARAM, 0.0)

        self.declare_parameter(self.VOLTAGE_SPEED_PARAM, 0.05)
        self.declare_parameter(self.CURRENT_SPEED_PARAM, 0.2)

        self.voltage_speed = self.get_parameter(self.VOLTAGE_SPEED_PARAM).value
        self.current_speed = self.get_parameter(self.CURRENT_SPEED_PARAM).value

        print("Initialising ROS Battery Tester")
        
        # Message Type, Topic Name, Quality of Service 
        self.pub = self.create_publisher(BatteryStatus, '/battery_test_input', 10)

        # Set the starting variables
        self.run = True

        self.voltage = self.get_parameter(self.VOLTAGE_PARAM).value
        self.voltage_target = 0
        self.voltage_flag = True

        self.current = self.get_parameter(self.CURRENT_PARAM).value
        self.current_target = 0
        self.current_flag = True

        # Stores the previous data
        self.prevData = BatteryStatus()

        # Start the randomisers
        self.Randomise("voltage")
        self.Randomise("current")

        # Run the program at the specified frequency
        self.timer = self.create_timer(
            1.0 / self.get_parameter(self.FREQUENCY_PARAM).value,
            self.Run
        )

    # Runs a program for the Battery
    def Run(self):

            # Adjust the values
            self.ChangeValue("voltage")
            self.ChangeValue("current")

            # Create the ROS message
            msg = BatteryStatus()
            msg.header.stamp = self.get_clock().now().to_msg()
            msg.voltage = float(self.voltage)
            msg.current = float(self.current)

            # Output the ROS message
            self.get_logger().info("Publishing data...")
            self.pub.publish(msg)
            
            # Store the previous message
            self.prevData = msg


    # Changes a value depending on where it is towards target value
    # Takes in a target, flag and speed and then is able to adjust the value
    def ChangeValue(self, name):
        value = getattr(self, name)
        target = getattr(self, name + "_target")
        flag = getattr(self, name + "_flag")

        speed = getattr(self, name + "_speed")

        minimum = self.get_parameter(name + "_min").value
        maximum = self.get_parameter(name + "_max").value

        # Checks to see if it has not reached the target yet
        if (value < target and flag) or (value > target and not flag):
            value += (speed / self.get_parameter(self.FREQUENCY_PARAM).value * self.GetFlagMultiplier(flag))
        # If it has reached the target, re-randomise
        else:
            self.Randomise(name)

        value = max(minimum, min(maximum, value))
        setattr(self, name, value)
        

    # Randomises a target value
    def Randomise (self, name):
        minimum = self.get_parameter(name + "_min").value
        maximum = self.get_parameter(name + "_max").value

        target = random.uniform(minimum, maximum)

        setattr(self, name + "_target", target)
        setattr(self, name + "_flag", getattr(self, name) < target)


    # Returns a float -1 or 1 depending flag is True(1) or False(-1)
    def GetFlagMultiplier (self, flag):
        if flag:
            return 1.0
        else:
            return -1.0



# Main function for setting up the ROS node  
def main (args = None):
    rclpy.init(args = args)
    publisher = BatteryTest()
    try:
        rclpy.spin(publisher)

    except KeyboardInterrupt:
        pass

    finally:
        publisher.destroy_node()
        rclpy.shutdown()

# This code is called when 'python3' is used to run the script   
if __name__ == "__main__":
    main()