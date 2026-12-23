# Muestra cada segundo la fecha, la hora y la temperatura de un reloj DS3231, y lo pone en hora
# si la perdió.
from machine import I2C, Pin
from ds3231 import DS3231
import time

reloj = DS3231(I2C(0, sda=Pin(SDA), scl=Pin(SCL)))
if reloj.lost_power():
    print("Reloj sin hora: se pone en hora")
    reloj.datetime((2026, 1, 1, 12, 0, 0))

anterior = None
while True:
    ahora = reloj.datetime()
    if ahora != anterior:
        anterior = ahora
        print("%04d-%02d-%02d %02d:%02d:%02d" % ahora, " %.2f °C" % reloj.temperature())
    time.sleep_ms(20)
