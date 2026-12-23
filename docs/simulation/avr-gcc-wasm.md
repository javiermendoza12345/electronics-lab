# Compilador de Arduino en el navegador (avr-gcc en WebAssembly)

El usuario escribe el `.ino` y pulsa **Compilar** o **Ejecutar**: el sketch se compila dentro
del navegador, en un Worker, sin servidor. Archivos publicados en
`frontend/public/engines/avr-gcc/` (con `SHA256SUMS`, verificado en CI).

## Qué se ejecuta

| Paso | Programa | Origen |
| --- | --- | --- |
| C++ → ensamblador | `cc1plus` | GCC 7.3.0 de Atmel 3.7.0 (paquete `gcc-avr` de Ubuntu 24.04) |
| ensamblador → objeto | `as` | binutils 2.26 de Atmel 3.7.0 (`binutils-avr`) |
| enlace | `ld` | ídem |
| ELF → Intel HEX | `objcopy` | ídem |

Son los mismos fuentes que el `avr-gcc` nativo que genera los ejemplos `.hex` del repositorio:
**los 13 ejemplos compilados en el navegador dan un `.hex` idéntico byte a byte** al del
compilador nativo con las mismas opciones (comprobado al construir; la prueba automática
comprueba además que compilan y funcionan en el simulador).

No se usa el driver `gcc`: `packages/arduino/src/compiler/toolchain.ts` llama a cada programa
con los argumentos que el driver les pasaría para `-mmcu=atmega328p` (sacados de
`avr-g++ -###`). Cada paso crea una instancia nueva del módulo (GCC guarda estado global); el
`.wasm` se compila una sola vez.

Opciones: las del IDE de Arduino 1.8 para el Uno (`arduino:avr` 1.8.6) **sin LTO**: el LTO
necesita el plugin del enlazador, que no funciona en WebAssembly. Los programas ocupan algo más
que en el IDE (entre un 7 y un 24 % en los ejemplos, unos cientos de bytes).

## Preprocesado del sketch

`compiler/sketch.ts` hace lo que el IDE: antepone `#include <Arduino.h>` y añade prototipos de
las funciones de nivel superior justo antes de la primera, con directivas `#line` para que los
errores den la línea del `.ino`. Implementación propia (sin ctags): ignora plantillas, métodos
`Clase::metodo`, funciones con argumentos por defecto, `struct`/`class`/`namespace` y lo que
haya en comentarios o cadenas.

## Bibliotecas

El sysroot (`sysroot.tar.gzip`, ~550 KB) lleva las cabeceras de GCC y avr-libc (solo la `io`
del ATmega328P), `libgcc`/`libc`/`libm`, el núcleo de Arduino 1.8.6 ya compilado (`core.a`) y
las bibliotecas precompiladas con sus cabeceras: Wire, SPI, SoftwareSerial, EEPROM (del
núcleo), Servo, LiquidCrystal, Stepper, DHT, OneWire, DallasTemperature, Keypad, MFRC522, Adafruit_NeoPixel,
Adafruit_BusIO, Adafruit_Sensor, Adafruit_MPU6050, RTClib, Adafruit_GFX (con siete de sus fuentes) y
Adafruit_SSD1306 (versiones fijadas en
`engines-build/avr-gcc/LIBRARIES`) y LiquidCrystal_I2C, implementación propia con licencia MIT
(`engines-build/avr-gcc/libraries/`) con la interfaz de la biblioteca habitual. Una biblioteca
se añade a la compilación cuando el sketch incluye una de sus cabeceras (y sus dependencias,
p. ej. LiquidCrystal_I2C → Wire).

Añadir una biblioteca: una línea en `LIBRARIES`, `assets.sh`, actualizar `AVR_GCC_VERSION` y
la lista de la pestaña Programa.

## Descarga y caché sin conexión

Unos 5,5 MB (cc1plus 4 MB). No entran en el precache de la PWA: se descargan al compilar por
primera vez y el service worker los guarda (CacheFirst, caché `elab-avr-gcc`). Las URL llevan
`?v=AVR_GCC_VERSION` (12 primeros caracteres del SHA-256 de `SHA256SUMS`; una prueba lo
comprueba), así una versión nueva nunca se mezcla con la anterior.

Los `.wasm` y el sysroot se publican comprimidos con extensión `.gzip` (no `.gz`, que algunos
servidores sirven con `Content-Encoding: gzip`); el Worker los descomprime con
`DecompressionStream` si llegan comprimidos.

CSP: no hace falta nada nuevo. Los módulos son ES del mismo origen, el WebAssembly ya estaba
permitido (`'wasm-unsafe-eval'`) y el código Emscripten no usa `eval`.

## Errores

`compiler/diagnostics.ts` convierte la salida de `cc1plus` y `ld` en diagnósticos con línea,
columna y, para los mensajes más habituales, una explicación en español (falta `;`, variable no
declarada, llave sin cerrar, biblioteca que no existe, función sin definir, programa que no
cabe...). El editor los marca con `@codemirror/lint`.

## Reconstruir

```bash
engines-build/avr-gcc/build.sh    # Docker; programas WebAssembly (~10 min con 4 núcleos)
engines-build/avr-gcc/assets.sh   # gcc-avr nativo; sysroot con núcleo y bibliotecas
```

`fetch.sh` descarga los paquetes fuente de Ubuntu listados en `SOURCES` y comprueba su SHA-256;
`compile.sh` (dentro de `emscripten/emsdk:4.0.10`) aplica los parches de Debian y compila. Lo
que hubo que resolver:

- `--host=i686-pc-linux-gnu` (wasm32 es ILP32) y `--build` distinto para que `configure` no
  ejecute pruebas; los programas generadores de GCC se compilan con el `gcc` nativo.
- `psignal`/`strsignal` ya existen en la libc de Emscripten (`ac_cv_func_*=yes`).
- `all-gcc` intenta enlazar `gcov-tool`, que necesita `ftw`: `make -k` y se comprueba que
  `cc1plus.wasm` existe.
- binutils llama a funciones a través de punteros de otro tipo: `-sEMULATE_FUNCTION_POINTER_CASTS`.
- El `configure` de GCC sondea el ensamblador: se compila antes un binutils nativo para AVR.
- El `ld` de WebAssembly no encuentra su guion por defecto: se pasa `-T avr5.xn` (el mismo que
  elige el `avr-ld` nativo).
- El tarball `dfsg` de GMP no trae `doc/`: un `Makefile.in` vacío.

## Licencias

GCC y binutils: GPL-3.0 (programas compilados con ellos no quedan sujetos: excepción de la
biblioteca de ejecución de GCC). GMP, MPFR y MPC (dentro de `cc1plus`): LGPL-3.0. avr-libc: BSD.
Núcleo de Arduino y sus bibliotecas, Servo, LiquidCrystal, Stepper y Keypad: LGPL-2.1; Adafruit_NeoPixel:
LGPL-3.0; DHT, OneWire, DallasTemperature, RTClib y Adafruit_BusIO: MIT; Adafruit_GFX, Adafruit_SSD1306 y
Adafruit_MPU6050: BSD; Adafruit_Sensor: Apache-2.0; MFRC522: dominio público (Unlicense). La aplicación es MIT: el compilador es un programa aparte que se descarga
junto a ella (agregado, GPL-3.0 §5).

Código fuente correspondiente: `engines-build/avr-gcc/` (scripts y parches aplicados) y los
paquetes fuente de Ubuntu de `SOURCES` (URL y SHA-256), indicados también en
`frontend/public/engines/avr-gcc/README.txt` junto a los binarios. Textos de licencia en
`frontend/public/engines/avr-gcc/licenses/`.
