# Sensores DHT11 y DHT22: misma API que el módulo dht de MicroPython.
import _elab
from machine import Pin


class DHTBase:
    def __init__(self, pin):
        self.pin = pin
        self.buf = bytearray(5)

    def measure(self):
        p = self.pin
        # Como en la placa: la línea descansa 250 ms antes de pedir la lectura.
        p.init(Pin.OUT, value=1)
        _elab.sleep_us(250000)
        p.off()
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


class DHT11(DHTBase):
    def humidity(self):
        return self.buf[0]

    def temperature(self):
        return self.buf[2]


class DHT22(DHTBase):
    def humidity(self):
        return (self.buf[0] << 8 | self.buf[1]) * 0.1

    def temperature(self):
        t = ((self.buf[2] & 0x7F) << 8 | self.buf[3]) * 0.1
        return -t if self.buf[2] & 0x80 else t
