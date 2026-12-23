# Lee todos los termómetros DS18B20 de un mismo pin. Entre DATA y 3,3 V hace falta una
# resistencia de 4,7 kohmios.
from machine import Pin
from onewire import OneWire
from ds18x20 import DS18X20
import time

sensores = DS18X20(OneWire(Pin(DATOS)))
direcciones = sensores.scan()
print("Sensores encontrados:", len(direcciones))

while True:
    if not direcciones:
        time.sleep(1)
        direcciones = sensores.scan()
        continue
    sensores.convert_temp()
    time.sleep_ms(750)  # Lo que tardan en medir con 12 bits.
    for n, rom in enumerate(direcciones, 1):
        print("Sensor %d: %.2f °C" % (n, sensores.read_temp(rom)))
