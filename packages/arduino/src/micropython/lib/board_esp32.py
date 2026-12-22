# ESP32 DevKit V1 (ESP32-WROOM-32).
GPIO = (0, 1, 2, 3, 4, 5, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 23, 25, 26, 27, 32, 33, 34, 35, 36, 39)
INPUT_ONLY = (34, 35, 36, 39)
NAMES = {}
LABEL = "%d"
ADC_PINS = (0, 2, 4, 12, 13, 14, 15, 25, 26, 27, 32, 33, 34, 35, 36, 39)
ADC_CHANNELS = {}
ADC_ATTEN = 0
ADC_RANGE_MV = (1100, 1500, 2200, 3300)
DAC_PINS = (25, 26)
PWM_FREQ = 5000
PWM_DUTY = 32768
I2C = {0: (19, 18), 1: (26, 25)}
SPI = {1: (14, 13, 12), 2: (18, 23, 19)}
UART = {0: (1, 3), 1: (5, 4), 2: (17, 16)}
FREQ = 160000000
I2C_ERR = 19
WIFI = True


def check_i2c(id, sda, scl):
    pass
