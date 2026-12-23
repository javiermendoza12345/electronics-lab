# Bus 1-Wire: misma API que el módulo onewire de MicroPython.
import _elab
from machine import Pin


class OneWireError(Exception):
    pass


class OneWire:
    SEARCH_ROM = 0xF0
    MATCH_ROM = 0x55
    SKIP_ROM = 0xCC

    def __init__(self, pin):
        self.pin = pin
        pin.init(Pin.OPEN_DRAIN, Pin.PULL_UP, value=1)
        _elab.sleep_us(25)

    def _bits(self, value, n):
        _elab.host(21, self.pin._n, value, n)
        _elab.sleep_us(70 * n + 5)
        return _elab.host(22, self.pin._n)

    def reset(self, required=False):
        _elab.host(20, self.pin._n)
        _elab.sleep_us(960)
        found = bool(_elab.host(22, self.pin._n))
        if required and not found:
            raise OneWireError
        return found

    def readbit(self):
        return self._bits(1, 1)

    def readbyte(self):
        return self._bits(0xFF, 8)

    def readinto(self, buf):
        for i in range(len(buf)):
            buf[i] = self.readbyte()

    def writebit(self, value):
        self._bits(1 if value else 0, 1)

    def writebyte(self, value):
        self._bits(value, 8)

    def write(self, buf):
        for b in buf:
            self.writebyte(b)

    def select_rom(self, rom):
        self.reset()
        self.writebyte(self.MATCH_ROM)
        self.write(rom)

    def scan(self):
        devices = []
        diff = 65
        rom = False
        for _ in range(0xFF):
            rom, diff = self._search_rom(rom, diff)
            if rom:
                devices.append(rom)
            if diff == 0:
                break
        return devices

    def _search_rom(self, l_rom, diff):
        if not self.reset():
            return None, 0
        self.writebyte(self.SEARCH_ROM)
        if not l_rom:
            l_rom = bytearray(8)
        rom = bytearray(8)
        next_diff = 0
        i = 64
        for byte in range(8):
            r_b = 0
            for bit in range(8):
                b = self.readbit()
                if self.readbit():
                    if b:  # Nadie contesta.
                        return None, 0
                elif not b:  # Hay sensores con un 0 y con un 1 en este bit.
                    if diff > i or ((l_rom[byte] & (1 << bit)) and diff != i):
                        b = 1
                        next_diff = i
                self.writebit(b)
                if b:
                    r_b |= 1 << bit
                i -= 1
            rom[byte] = r_b
        return rom, next_diff

    def crc8(self, data):
        crc = 0
        for byte in data:
            crc ^= byte
            for _ in range(8):
                crc = (crc >> 1) ^ 0x8C if crc & 1 else crc >> 1
        return crc
