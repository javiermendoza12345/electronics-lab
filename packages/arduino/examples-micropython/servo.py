# Barre un servo SG90 de 0° a 180° en pasos de 30°.
from machine import PWM, Pin
import time

servo = PWM(Pin(SENAL), freq=50)


def mover(grados):
    microsegundos = 544 + grados * (2400 - 544) // 180
    servo.duty_ns(microsegundos * 1000)


while True:
    for angulo in range(0, 181, 30):
        mover(angulo)
        print("Servo a", angulo, "grados")
        time.sleep_ms(500)
