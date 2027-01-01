std_msgs/Header header
float32 voltage         # Voltage in Volts
float32 current         # Negative when discharging (A)  (If unmeasured NaN)
float32 charge          # Current charge in Ah 
float32 percentage      # Charge percentage on 0 to 100 range


#based on https://docs.ros.org/en/noetic/api/sensor_msgs/html/msg/BatteryState.html
#or https://docs.ros.org/en/jade/api/sensor_msgs/html/msg/BatteryState.html