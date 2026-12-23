# Lee un teclado matricial 4x4: activa una fila cada vez y mira qué columnas bajan con ella.
from machine import Pin
import time

TECLAS = ("123A", "456B", "789C", "*0#D")
filas = [Pin(n, Pin.OPEN_DRAIN, value=1) for n in FILAS]
columnas = [Pin(n, Pin.IN, Pin.PULL_UP) for n in COLUMNAS]


def leer():
    for fila, teclas in zip(filas, TECLAS):
        fila.off()
        time.sleep_us(10)
        pulsadas = [t for c, t in zip(columnas, teclas) if not c.value()]
        fila.on()
        if pulsadas:
            return pulsadas[0]
    return None


print("Pulsa una tecla")
anterior = None
while True:
    tecla = leer()
    if tecla and tecla != anterior:
        print("Tecla:", tecla)
    anterior = tecla
    time.sleep_ms(20)
