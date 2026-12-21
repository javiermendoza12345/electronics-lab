# Sensor DHT11: misma API que el módulo dht de MicroPython.
import _elab
from machine import Pin


class DHT11:
    def __init__(self, pin):
        self.pin = pin
        self.buf = bytearray(5)

    def measure(self):
        p = self.pin
        p.init(Pin.OUT, value=0)
        _elab.sleep_us(18000)
        _elab.host(18, p._n)
        p.init(Pin.IN, Pin.PULL_UP)
        _elab.sleep_us(6000)
        n = _elab.host(19, p._n, 0, 0, 0, None, self.buf)
        if n < 40:
            raise OSError(110, "ETIMEDOUT")
        b = self.buf
        if (b[0] + b[1] + b[2] + b[3]) & 255 != b[4]:
            raise Exception("checksum error")

    def humidity(self):
        return self.buf[0]

    def temperature(self):
        return self.buf[2]
