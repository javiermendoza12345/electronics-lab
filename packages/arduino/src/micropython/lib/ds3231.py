# Reloj de tiempo real DS3231 por I2C.
#   reloj = DS3231(I2C(0, sda=Pin(4), scl=Pin(5)))
#   reloj.datetime((2026, 1, 31, 12, 30, 0))   # lo pone en hora
#   año, mes, día, hora, minuto, segundo = reloj.datetime()


def _bcd(n):
    return n // 10 << 4 | n % 10


def _dec(b):
    return (b >> 4) * 10 + (b & 15)


class DS3231:
    def __init__(self, i2c, addr=0x68):
        self.i2c = i2c
        self.addr = addr

    def datetime(self, dt=None):
        if dt is None:
            s, m, h, _, d, mo, y = self.i2c.readfrom_mem(self.addr, 0, 7)
            return (2000 + _dec(y), _dec(mo & 31), _dec(d), _dec(h & 63), _dec(m), _dec(s))
        y, mo, d, h, m, s = dt[:6]
        a = (14 - mo) // 12
        n = y - a
        wd = (d + n + n // 4 - n // 100 + n // 400 + 31 * (mo + 12 * a - 2) // 12) % 7
        self.i2c.writeto_mem(self.addr, 0, bytes((_bcd(s), _bcd(m), _bcd(h), wd or 7, _bcd(d), _bcd(mo), _bcd(y - 2000))))
        status = self.i2c.readfrom_mem(self.addr, 0x0F, 1)[0]
        self.i2c.writeto_mem(self.addr, 0x0F, bytes((status & 0x7F,)))

    def lost_power(self):
        return bool(self.i2c.readfrom_mem(self.addr, 0x0F, 1)[0] & 0x80)

    def temperature(self):
        h, l = self.i2c.readfrom_mem(self.addr, 0x11, 2)
        return (h - 256 if h & 128 else h) + (l >> 6) / 4
