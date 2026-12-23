# Lector RFID RC522 por SPI y tarjetas MIFARE Classic.
#   lector = MFRC522(SPI(0), cs=Pin(17), rst=Pin(20))
#   uid = lector.read_uid()              # bytes, o None si no hay una tarjeta nueva
#   lector.auth(4, uid)                  # con la clave de fábrica
#   datos = lector.read(4); lector.write(4, bytes(16)); lector.halt()
from time import sleep_ms, sleep_us


class MFRC522:
    KEY_A = 0x60
    KEY_B = 0x61

    def __init__(self, spi, cs, rst=None):
        self.spi = spi
        self.cs = cs
        cs.init(cs.OUT, value=1)
        if rst:
            rst.init(rst.OUT, value=0)
            sleep_us(10)
            rst.on()
            sleep_ms(50)
        self._w(0x01, 0x0F)
        sleep_ms(1)
        # Temporizador de 15 ms, modulación al 100 % y CRC con el valor inicial 0x6363.
        for reg, val in ((0x2A, 0x8D), (0x2B, 0x3E), (0x2C, 0), (0x2D, 30), (0x15, 0x40), (0x11, 0x3D)):
            self._w(reg, val)
        self._w(0x14, self._r(0x14) | 3)

    def _w(self, reg, val):
        self.cs.off()
        self.spi.write(bytes((reg << 1, val)))
        self.cs.on()

    def _r(self, reg):
        self.cs.off()
        self.spi.write(bytes((reg << 1 | 0x80,)))
        val = self.spi.read(1)[0]
        self.cs.on()
        return val

    def _start(self, cmd, data, bits=0):
        self._w(0x01, 0)
        self._w(0x04, 0x7F)
        self._w(0x05, 0x04)
        self._w(0x0A, 0x80)
        for b in data:
            self._w(0x09, b)
        self._w(0x0D, bits)
        self._w(0x01, cmd)
        if cmd == 0x0C:
            self._w(0x0D, bits | 0x80)

    def _wait(self, mask):
        for _ in range(200):
            irq = self._r(0x04)
            if irq & mask:
                return True
            if irq & 1:
                break
            sleep_us(100)
        return False

    def _send(self, data, bits=0):
        self._start(0x0C, data, bits)
        if not self._wait(0x30):
            return None
        return bytes(self._r(0x09) for _ in range(self._r(0x0A)))

    def _crc(self, data):
        self._start(0x03, data)
        while not self._r(0x05) & 4:
            pass
        return bytes(data) + bytes((self._r(0x22), self._r(0x21)))

    def read_uid(self):
        if not self._send(b"\x26", 7):
            return None
        uid = self._send(b"\x93\x20")
        if not uid or len(uid) != 5 or uid[0] ^ uid[1] ^ uid[2] ^ uid[3] != uid[4]:
            return None
        return uid[:4] if self._send(self._crc(b"\x93\x70" + uid)) else None

    def auth(self, block, uid, key=b"\xff\xff\xff\xff\xff\xff", mode=KEY_A):
        self._start(0x0E, bytes((mode, block)) + key + uid[:4])
        return self._wait(0x10) and bool(self._r(0x08) & 8)

    def read(self, block):
        data = self._send(self._crc(bytes((0x30, block))))
        return data[:16] if data and len(data) == 18 else None

    def write(self, block, data):
        for part in (bytes((0xA0, block)), data):
            ack = self._send(self._crc(part))
            if not ack or ack[0] & 15 != 10:
                return False
        return True

    def halt(self):
        self._send(self._crc(b"\x50\x00"))
        self._w(0x08, self._r(0x08) & 0xF7)
