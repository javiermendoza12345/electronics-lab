# Lee un sensor de temperatura y humedad DHT22 cada dos segundos, con un decimal.
from machine import Pin
from dht import DHT22
import time

sensor = DHT22(Pin(DATOS))

while True:
    try:
        sensor.measure()
        print("%.1f °C, %.1f %% de humedad" % (sensor.temperature(), sensor.humidity()))
    except OSError:
        print("El sensor no responde: revisa el cableado")
    time.sleep(2)
