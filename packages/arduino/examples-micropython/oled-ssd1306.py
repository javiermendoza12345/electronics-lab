# Dibuja un marco, los segundos y una barra que avanza en una pantalla OLED de 128x64.
from machine import I2C, Pin
from ssd1306 import SSD1306_I2C
import time

i2c = I2C(0, sda=Pin(SDA), scl=Pin(SCL), freq=400000)
oled = SSD1306_I2C(128, 64, i2c)

inicio = time.ticks_ms()
while True:
    ms = time.ticks_diff(time.ticks_ms(), inicio)
    oled.fill(0)
    oled.rect(0, 0, 128, 64, 1)
    oled.text("Hola, " + NOMBRE, 10, 10)
    oled.text("Segundos: %d" % (ms // 1000), 10, 28)
    oled.fill_rect(10, 48, ms % 10000 * 108 // 10000, 6, 1)
    # Lo dibujado aparece en la pantalla con show().
    oled.show()
    time.sleep_ms(50)
