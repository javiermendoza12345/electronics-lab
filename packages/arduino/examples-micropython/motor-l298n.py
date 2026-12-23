# Mueve un motor de corriente continua en los dos sentidos con un puente H L298N.
from machine import Pin, PWM
import time

adelante = Pin(IN1, Pin.OUT, value=0)
atras = Pin(IN2, Pin.OUT, value=0)
velocidad = PWM(Pin(ENA), freq=1000, duty_u16=0)


def mover(v):
    # v va de -100 (atrás a tope) a 100 (adelante a tope); con 0, frena.
    adelante.value(v > 0)
    atras.value(v < 0)
    velocidad.duty_u16(65535 if v == 0 else abs(v) * 65535 // 100)


while True:
    for v in (40, 70, 100, 0, -40, -70, -100, 0):
        print("Velocidad:", v, "%")
        mover(v)
        time.sleep(0.5)
