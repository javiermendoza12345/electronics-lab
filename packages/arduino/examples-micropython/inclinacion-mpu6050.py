# Calcula la inclinación de un MPU6050 con la gravedad que mide su acelerómetro.
from machine import I2C, Pin
from math import atan2, degrees, sqrt
from mpu6050 import MPU6050
import time

imu = MPU6050(I2C(0, sda=Pin(SDA), scl=Pin(SCL), freq=400000))

while True:
    x, y, z = imu.acceleration
    alabeo = degrees(atan2(y, z))
    cabeceo = degrees(atan2(-x, sqrt(y * y + z * z)))
    print("X: %.1f  Y: %.1f  Giro X: %.0f" % (alabeo, cabeceo, imu.gyro[0]))
    time.sleep_ms(200)
