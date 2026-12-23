# Acelerómetro y giroscopio MPU6050 por I2C.
#   imu = MPU6050(I2C(0, sda=Pin(4), scl=Pin(5)))
#   x, y, z = imu.acceleration   # en g
#   x, y, z = imu.gyro           # en grados por segundo
from struct import unpack


class MPU6050:
    def __init__(self, i2c, addr=0x68):
        self.i2c = i2c
        self.addr = addr
        if i2c.readfrom_mem(addr, 0x75, 1)[0] != 0x68:
            raise OSError("no es un MPU6050")
        i2c.writeto_mem(addr, 0x6B, b"\x01")  # Despierta: arranca dormido.

    def _read(self, reg, scale):
        return tuple(v / scale for v in unpack(">3h", self.i2c.readfrom_mem(self.addr, reg, 6)))

    @property
    def acceleration(self):
        return self._read(0x3B, 16384)

    @property
    def gyro(self):
        return self._read(0x43, 131)

    @property
    def temperature(self):
        return unpack(">h", self.i2c.readfrom_mem(self.addr, 0x41, 2))[0] / 340 + 36.53
