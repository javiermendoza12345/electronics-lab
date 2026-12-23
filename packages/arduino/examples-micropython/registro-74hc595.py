# Ocho LED con tres pines: un 74HC595 convierte los bits que llegan uno a uno en ocho salidas.
from machine import Pin
import time

datos = Pin(SER, Pin.OUT, value=0)
reloj = Pin(SRCLK, Pin.OUT, value=0)
salida = Pin(RCLK, Pin.OUT, value=0)


def mostrar(valor):
    for bit in range(7, -1, -1):
        datos.value(valor >> bit & 1)
        reloj.on()
        reloj.off()
    salida.on()  # Las ocho salidas cambian a la vez, al subir RCLK.
    salida.off()


while True:
    for i in range(8):
        mostrar(1 << i)
        time.sleep_ms(100)
    for n in range(32):
        mostrar(n)
        time.sleep_ms(100)
