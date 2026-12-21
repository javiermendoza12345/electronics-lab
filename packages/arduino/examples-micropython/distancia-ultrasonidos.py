# Mide la distancia con un HC-SR04 alimentado a 5 V.
from machine import Pin, time_pulse_us
import time

disparo = Pin(TRIG, Pin.OUT, value=0)
eco = Pin(ECHO, Pin.IN)


def distancia_cm():
    disparo.on()
    time.sleep_us(10)
    disparo.off()
    duracion = time_pulse_us(eco, 1, 30000)
    return duracion / 58.3 if duracion > 0 else None


while True:
    d = distancia_cm()
    print("Sin eco" if d is None else "%.1f cm" % d)
    time.sleep_ms(250)
