# Pulsador entre el pin y GND: cada pulsación genera una interrupción.
from machine import Pin
import time

led = Pin(LED, Pin.OUT)
boton = Pin(BOTON, Pin.IN, Pin.PULL_UP)
pulsaciones = 0


def al_pulsar(pin):
    global pulsaciones
    pulsaciones += 1
    print("Pulsaciones:", pulsaciones)


boton.irq(handler=al_pulsar, trigger=Pin.IRQ_FALLING)

while True:
    led.value(not boton.value())
    time.sleep_ms(10)
