# El LED de la placa se enciende y se apaga cada medio segundo.
from machine import Pin
import time

led = Pin(LED, Pin.OUT)

while True:
    led.toggle()
    print("LED:", led.value())
    time.sleep(0.5)
