# Escribe un saludo y los segundos en una pantalla LCD de 16x2 con adaptador I2C.
from machine import I2C, Pin
from lcd_i2c import LCD
import time

i2c = I2C(0, sda=Pin(SDA), scl=Pin(SCL), freq=100000)
print("Direcciones I2C:", [hex(d) for d in i2c.scan()])

lcd = LCD(i2c, 0x27)
lcd.putstr("Hola, " + NOMBRE)

inicio = time.ticks_ms()
while True:
    segundos = time.ticks_diff(time.ticks_ms(), inicio) // 1000
    lcd.move_to(0, 1)
    lcd.putstr("Segundos: %d" % segundos)
    time.sleep_ms(200)
