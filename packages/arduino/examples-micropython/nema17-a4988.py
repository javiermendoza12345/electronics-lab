# Motor NEMA 17 con driver A4988: una vuelta en cada sentido, acelerando y frenando.
# VMOT necesita una fuente aparte de 8 a 35 V, con la masa común.
from machine import Pin
import time

paso = Pin(STEP, Pin.OUT, value=0)
sentido = Pin(DIR, Pin.OUT, value=0)

PASOS_POR_VUELTA = 200
RAMPA = 40


def girar(pasos, horario):
    sentido.value(horario)
    for i in range(pasos):
        borde = min(i, pasos - 1 - i)
        paso.on()
        time.sleep_us(5)
        paso.off()
        time.sleep_us(5000 - borde * 75 if borde < RAMPA else 2000)


while True:
    girar(PASOS_POR_VUELTA, 1)
    time.sleep_ms(500)
    girar(PASOS_POR_VUELTA, 0)
    time.sleep_ms(500)
