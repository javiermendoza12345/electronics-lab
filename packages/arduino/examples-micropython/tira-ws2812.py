# Arcoíris que avanza en una tira de 8 LED direccionables WS2812.
from machine import Pin
from neopixel import NeoPixel
import time

tira = NeoPixel(Pin(DATOS), 8)


def color(posicion):
    # Rueda de colores: de 0 a 255 pasa por rojo, verde y azul.
    posicion %= 256
    if posicion < 85:
        return (255 - posicion * 3, posicion * 3, 0)
    if posicion < 170:
        posicion -= 85
        return (0, 255 - posicion * 3, posicion * 3)
    posicion -= 170
    return (posicion * 3, 0, 255 - posicion * 3)


desfase = 0
while True:
    for i in range(len(tira)):
        tira[i] = color(i * 32 + desfase)
    tira.write()
    desfase += 8
    time.sleep_ms(50)
