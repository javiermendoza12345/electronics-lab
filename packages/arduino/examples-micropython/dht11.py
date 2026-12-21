# Lee un sensor de temperatura y humedad DHT11 cada segundo.
from machine import Pin
from dht import DHT11
import time

sensor = DHT11(Pin(DATOS))

while True:
    try:
        sensor.measure()
        print("%d °C, %d %% de humedad" % (sensor.temperature(), sensor.humidity()))
    except OSError:
        print("El sensor no responde: revisa el cableado")
    time.sleep(1)
