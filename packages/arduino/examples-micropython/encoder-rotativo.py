# Cuenta los pasos de un encoder rotativo KY-040 y pone la cuenta a cero con su pulsador.
from machine import Pin
import time

clk = Pin(CLK, Pin.IN)
dt = Pin(DT, Pin.IN)
boton = Pin(SW, Pin.IN, Pin.PULL_UP)
posicion = 0


def girar(pin):
    global posicion
    # Cuando CLK baja, DT dice hacia dónde: si sigue alto, a la derecha.
    posicion += 1 if dt.value() else -1


clk.irq(girar, Pin.IRQ_FALLING)

mostrada = None
while True:
    if not boton.value():
        posicion = 0
    if posicion != mostrada:
        mostrada = posicion
        print("Posición:", mostrada)
    time.sleep_ms(10)
