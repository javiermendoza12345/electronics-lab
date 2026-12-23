# Avisos de terceros

## ngspice

`frontend/public/engines/ngspice/` contiene ngspice 47 compilado a WebAssembly.
Fuente: https://ngspice.sourceforge.io/. Licencia: BSD-3-Clause (núcleo; el build
excluye los componentes LGPL/GPL, ver `docs/simulation/ngspice-wasm.md`).

Copyright 1985-2026 The Regents of the University of California and the ngspice
contributors. Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the conditions of the BSD-3-Clause
license are met. See the `COPYING` file of the ngspice distribution.

Partes del núcleo incluidas bajo otras licencias permisivas: `src/maths/sparse`
(MIT/Expat), `src/frontend/commands.c` y `src/spicelib/devices/dev.c` (PostgreSQL).

## Compilador de Arduino (avr-gcc en WebAssembly)

`frontend/public/engines/avr-gcc/` contiene avr-gcc 7.3.0 (`cc1plus`) y GNU binutils 2.26
(`as`, `ld`, `objcopy`) de Atmel 3.7.0 compilados a WebAssembly, y un sysroot con avr-libc,
libgcc, el núcleo de Arduino 1.8.6 y bibliotecas precompiladas. Se descargan aparte de la
aplicación, la primera vez que se compila.

| Parte | Licencia |
| --- | --- |
| GCC, GNU binutils | GPL-3.0-or-later; los programas compilados no quedan sujetos (GCC Runtime Library Exception 3.1) |
| GMP, MPFR, MPC (dentro de `cc1plus`) | LGPL-3.0-or-later |
| libgcc | GPL-3.0 con la GCC Runtime Library Exception |
| avr-libc | BSD modificada |
| ArduinoCore-avr 1.8.6, Wire, SPI, SoftwareSerial, EEPROM | LGPL-2.1-or-later |
| Servo 1.3.0, LiquidCrystal 1.0.7, Stepper 1.1.3 (arduino-libraries) | LGPL-2.1-or-later |
| Adafruit_NeoPixel 1.15.6 | LGPL-3.0-or-later |
| DHT sensor library 1.4.7 (Adafruit) | MIT, Copyright (c) 2020 Adafruit Industries |
| OneWire 2.3.8 (Paul Stoffregen) | MIT, Copyright (c) 2007 Jim Studt; CRC de Dallas Semiconductor Corporation, Copyright (c) 2000 |
| DallasTemperature 4.1.0 | MIT, Copyright (c) 2024 Miles Burton |
| Keypad 3.1.1 (Mark Stanley, Alexander Brevig) | LGPL-2.1-only |
| MFRC522 1.4.12 (miguelbalboa/rfid) | Unlicense (dominio público) |
| Adafruit_Sensor 1.2.0 | Apache-2.0 |
| Adafruit_MPU6050 2.2.9 | BSD-3-Clause, Copyright (c) 2019 Bryan Siepert para Adafruit Industries |
| RTClib 2.1.4 (JeeLabs, Adafruit) | MIT, Copyright (c) 2019 Adafruit Industries |
| Adafruit_BusIO 1.17.4 | MIT, Copyright (c) 2017 Adafruit Industries |
| Adafruit_GFX 2.0.1 | BSD-2-Clause, Copyright (c) 2012 Adafruit Industries |
| Adafruit_SSD1306 2.5.18 | BSD-3-Clause, Copyright (c) 2012 Adafruit Industries |
| LiquidCrystal_I2C (propia, `engines-build/avr-gcc/libraries/`) | MIT |

Los textos de las licencias están en `frontend/public/engines/avr-gcc/licenses/` y el aviso de
dónde obtener el código fuente correspondiente en `frontend/public/engines/avr-gcc/README.txt`:
los scripts de `engines-build/avr-gcc/` y los paquetes fuente de Ubuntu de `SOURCES`. El
compilador es un programa aparte de la aplicación (agregado, GPL-3.0 §5); la aplicación sigue
siendo MIT. Detalles en `docs/simulation/avr-gcc-wasm.md`.

## MicroPython

`frontend/public/engines/micropython/` contiene MicroPython 1.26.1 compilado a WebAssembly con un
port propio (`engines-build/micropython/port/`), y `packages/arduino/src/micropython/lib/asyncio/`
su biblioteca asyncio. Fuente: https://github.com/micropython/micropython. Licencia: MIT,
Copyright (c) 2013-2025 Damien P. George; texto en `frontend/public/engines/micropython/LICENSE.txt`.

`requests.py` y `umqtt/` de `packages/arduino/src/micropython/lib/` son de micropython-lib v1.26.0,
sin cambios. Fuente: https://github.com/micropython/micropython-lib. Licencia: MIT, Copyright (c)
2013, 2014 micropython-lib contributors; el texto es el mismo.

## ArduinoCore-avr (ejemplos de Arduino)

Los `.hex` de `packages/arduino/examples/` enlazan estáticamente el núcleo de Arduino
para AVR, versión 1.8.6 (commit `42fa4a1ea1b1b11d1cc0a60298e529d37f9d14bd`),
https://github.com/arduino/ArduinoCore-avr. Licencia: LGPL-2.1-or-later. Junto a
cada `.hex` están las fuentes del sketch, y `engines-build/arduino-examples/build.sh`
descarga esa versión exacta del núcleo y vuelve a generarlos, de modo que se pueden
volver a enlazar con una versión modificada del núcleo. Compilados con avr-gcc 7.3.0
y avr-libc (licencia BSD modificada).

## Dependencias npm

Las dependencias npm conservan sus propias licencias (MIT, ISC, Apache-2.0, BSD,
MPL-2.0); `pnpm check:licenses` las verifica contra una lista permitida.

Incluidas en la aplicación publicada (Fase 2):

| Paquete | Licencia | Uso |
| --- | --- | --- |
| React, React DOM | MIT | Interfaz |
| Konva, react-konva | MIT | Lienzo del editor |
| Zustand | MIT | Estado del editor |
| Zod | MIT | Validación del formato de proyecto |
| Dexie.js | Apache-2.0 | IndexedDB. Copyright Dexie.js contributors; se conserva su aviso de licencia en el bundle |
| Lucide React | ISC | Iconos |
| Workbox (vía vite-plugin-pwa) | MIT | Service worker para uso sin conexión |
| avr8js | MIT | Emulador del ATmega328P (Fase 4) |
| CodeMirror 6 (`codemirror`, `@codemirror/*`, `@lezer/*`) | MIT | Editor de código (Fase 4); `@codemirror/lint` marca los errores de compilación |
| Blockly | Apache-2.0 | Programar Arduino con bloques (se descarga solo al usarlo). Copyright Google LLC y Raspberry Pi Foundation; `frontend/public/blockly/` contiene cuatro de sus iconos, sin cambios, y su licencia |
| three.js | MIT | Vista 3D de la placa montada (se descarga solo al abrirla) |

Solo de desarrollo: Vite, Tailwind CSS, TypeScript, ESLint, Vitest, jsdom (MIT),
fake-indexeddb (Apache-2.0) y Playwright (Apache-2.0).

## Versión de escritorio (Tauri)

Los instaladores de `desktop/` enlazan Tauri 2 y sus dependencias de Rust, casi todas con
licencia MIT o Apache-2.0. `serialport` (acceso al puerto USB), `cssparser`, `selectors`,
`dtoa-short` y `option-ext` usan MPL-2.0: su código fuente está en crates.io y no se ha
modificado. La vista web es la del sistema (WebView2, WebKit o WebKitGTK) y no se incluye.

Los instaladores llevan además el ejecutable de ngspice 47 (`engines-build/ngspice/native.sh`),
un programa aparte que la aplicación lanza para simular. En Linux y macOS se compila de la
fuente oficial con las mismas exclusiones que la versión WebAssembly (solo BSD-3-Clause y
licencias permisivas). En Windows es el binario oficial del proyecto ngspice, que incluye KLU
(LGPL-2.1-or-later) y usa las DLL de libsndfile (LGPL-2.1-or-later), libsamplerate
(BSD-2-Clause) y el entorno OpenMP de LLVM (Apache-2.0 con excepción LLVM); su código fuente
está en https://sourceforge.net/projects/ngspice/.
