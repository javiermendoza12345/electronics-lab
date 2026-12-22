# Raspberry Pi Pico (RP2040).
GPIO = tuple(range(23)) + (25, 26, 27, 28)
INPUT_ONLY = ()
NAMES = {"LED": 25}
NAMES.update((("GP%d" % n, n) for n in GPIO))
LABEL = "GPIO%d"
ADC_PINS = (26, 27, 28)
ADC_CHANNELS = {0: 26, 1: 27, 2: 28, 3: 29, 4: 4}
ADC_ATTEN = 3
ADC_RANGE_MV = (3300, 3300, 3300, 3300)
DAC_PINS = ()
PWM_FREQ = 1907
PWM_DUTY = 0
I2C = {0: (4, 5), 1: (6, 7)}
SPI = {0: (18, 19, 16), 1: (10, 11, 8)}
UART = {0: (0, 1), 1: (4, 5)}
FREQ = 125000000
I2C_ERR = 5
WIFI = False


def check_i2c(id, sda, scl):
    # Cada bus solo sale por ciertos pines (hoja de datos del RP2040, tabla de funciones).
    if sda % 4 != 2 * id or scl % 4 != 2 * id + 1:
        raise ValueError("bad SDA pin" if sda % 4 != 2 * id else "bad SCL pin")
