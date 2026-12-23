# Raspberry Pi Pico y ESP32 con MicroPython

El intérprete es MicroPython 1.26.1 compilado a WebAssembly con un port propio
(`engines-build/micropython/port/`). El hardware se simula por su comportamiento: no se emulan las
instrucciones del RP2040 ni del ESP32.

## Tiempo

- Cada bytecode y cada operación interna (llamadas, memoria, recolector, decimales, textos, enteros
  largos) tiene su coste en cada placa, medido con el firmware oficial. Con 15 programas que no
  intervienen en el ajuste, el error típico es del 10 % y el mayor, del 50 %. Método, fuentes y
  límites: `engines-build/micropython/calibration/README.md`.
- `machine`, `network` y `socket` están en Python aquí y en C en la placa: su bytecode no cuesta
  tiempo y cada función cobra lo medido (`packages/arduino/src/micropython/costs.ts`).
- Compilar `main.py` y las bibliotecas no cuesta tiempo: el reloj empieza con el programa.
- El circuito ve los pines cada 20 µs; el analizador lógico, cada flanco a su hora.
- `sleep`, los temporizadores y los buses usan el tiempo simulado, que comparten con el circuito.
- El intérprete se suspende (Asyncify) cuando gasta su intervalo de co-simulación y sigue en el
  siguiente. La consola del ESP32 va a 115200 baudios con un búfer de 128 bytes; la de la Pico, por USB.

## Hardware

- `machine`: Pin (con interrupciones), PWM, ADC, DAC en el ESP32, I2C, SPI, UART y Timer.
- `neopixel`, `dht`, `lcd_i2c` y `asyncio`.
- Un PWM de periodo mayor que 200 µs mueve el circuito flanco a flanco; uno más rápido entra como su
  valor medio, y el analizador lógico recibe igualmente sus flancos si el periodo es de 20 µs o más.
- WiFi simulado en el ESP32: ver [red-wifi.md](red-wifi.md).
- Sin Bluetooth, PIO, segundo núcleo ni programas compilados (`.uf2`, `.bin`).

## Construcción

`engines-build/micropython/build.sh` (Docker). El recolector de basura busca punteros en la pila, así
que `--spill-pointers` se aplica **antes** de `--asyncify`; al revés, la memoria se corrompe al
reanudar. Tras cambiar la lista de costes de `port/mpconfigport.h` hay que repetir la calibración.
Tras regenerar, actualiza `MICROPYTHON_VERSION` en
`frontend/src/simulation/engines/micropython/protocol.ts` (una prueba lo comprueba).
