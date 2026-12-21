# Pantalla LCD 16x2 con adaptador I2C PCF8574.
#   lcd = LCD(I2C(0, sda=Pin(4), scl=Pin(5)), 0x27)
#   lcd.move_to(0, 1); lcd.putstr("Hola")
from time import sleep_ms, sleep_us


class LCD:
    def __init__(self, i2c, addr=0x27, rows=2, cols=16):
        self.i2c = i2c
        self.addr = addr
        self.rows = rows
        self.cols = cols
        self.light = 8
        sleep_ms(50)
        for v in (0x30, 0x30, 0x30, 0x20):
            self._nibble(v)
            sleep_ms(5)
        for c in (0x28, 0x0C, 0x06):
            self._byte(c, 0)
        self.clear()

    def _nibble(self, v):
        self.i2c.writeto(self.addr, bytes((v | self.light | 4, v | self.light)))

    def _byte(self, b, rs):
        h = (b & 0xF0) | rs | self.light
        l = ((b << 4) & 0xF0) | rs | self.light
        self.i2c.writeto(self.addr, bytes((h | 4, h, l | 4, l)))
        sleep_us(50)

    def clear(self):
        self._byte(1, 0)
        sleep_ms(2)

    def move_to(self, col, row):
        self._byte(0x80 | (col + 0x40 * row), 0)

    def putstr(self, text):
        for ch in text:
            self._byte(ord(ch) & 255, 1)

    def backlight(self, on):
        self.light = 8 if on else 0
        self.i2c.writeto(self.addr, bytes((self.light,)))
