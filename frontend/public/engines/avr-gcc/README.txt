Compilador de Arduino de Electronics Lab
========================================

Estos archivos son avr-gcc 7.3.0 (cc1plus) y GNU binutils 2.26 (as, ld, objcopy) para AVR
compilados a WebAssembly, y un sysroot con avr-libc, libgcc, el núcleo de Arduino 1.8.6 y
bibliotecas de Arduino precompiladas.

Licencias (textos en licenses/):
- GCC, binutils: GNU GPL 3.0 (GPL-3.0.txt). Los programas compilados con ellos no quedan
  sujetos a la GPL (GCC-RUNTIME-LIBRARY-EXCEPTION-3.1.txt).
- GMP, MPFR, MPC (dentro de cc1plus): GNU LGPL 3.0 (LGPL-3.0.txt).
- avr-libc: licencia BSD (avr-libc.txt).
- Núcleo de Arduino, Wire, SPI, SoftwareSerial, EEPROM, Servo, LiquidCrystal, Stepper, Keypad:
  GNU LGPL 2.1 (LGPL-2.1.txt). Adafruit_NeoPixel: GNU LGPL 3.0. DHT sensor library: MIT
  (DHT-sensor-library-MIT.txt). Adafruit_BusIO: MIT (Adafruit-BusIO-MIT.txt). Adafruit_GFX y
  Adafruit_SSD1306: BSD (Adafruit-GFX-BSD.txt, Adafruit-SSD1306-BSD.txt). LiquidCrystal_I2C: MIT (Electronics Lab).
  OneWire, DallasTemperature y RTClib: MIT (OneWire-MIT.txt, DallasTemperature-MIT.txt,
  RTClib-MIT.txt). Adafruit_MPU6050: BSD (Adafruit-MPU6050-BSD.txt). Adafruit_Sensor:
  Apache 2.0 (Adafruit-Sensor-Apache-2.0.txt). MFRC522: Unlicense (MFRC522-Unlicense.txt).

Código fuente correspondiente
-----------------------------
Repositorio: https://github.com/javiermendoza12345/electronics-lab
- engines-build/avr-gcc/: scripts de compilación (build.sh, compile.sh, Dockerfile, assets.sh)
  y la lista exacta de fuentes con su SHA-256 (SOURCES) y de bibliotecas con su commit
  (LIBRARIES).
- Fuentes de GCC, binutils, GMP, MPFR, MPC y avr-libc: paquetes fuente de Ubuntu 24.04
  (gcc-avr 7.3.0+Atmel3.7.0-1, binutils-avr 2.26.20160125+Atmel3.7.0-2, gmp 6.3.0, mpfr4 4.2.1,
  mpclib3 1.3.1, avr-libc 2.0.0+Atmel3.7.0-1) en https://archive.ubuntu.com/ubuntu/pool/
  con los parches de Debian que se aplican.
- Núcleo de Arduino: https://github.com/arduino/ArduinoCore-avr, etiqueta 1.8.6.
