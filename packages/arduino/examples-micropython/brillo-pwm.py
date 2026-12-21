# Lee un potenciómetro (entre 3,3 V y GND) y regula con PWM el brillo de un LED.
from machine import ADC, PWM, Pin
import time

entrada = ADC(Pin(ENTRADA))
if RANGO is not None:
    entrada.atten(RANGO)
led = PWM(Pin(LED_EXTERNO), freq=1000)

while True:
    valor = entrada.read_u16()
    led.duty_u16(valor)
    print("Voltios:", round(valor * 3.3 / 65535, 2))
    time.sleep_ms(200)
