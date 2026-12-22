# Raspberry Pi Pico y ESP32 con MicroPython

El intérprete es MicroPython 1.26.1 compilado a WebAssembly con un port propio
(`engines-build/micropython/port/`). El hardware se simula por su comportamiento: no se emulan las
instrucciones del RP2040 ni del ESP32.

## Tiempo

- Cada operación del intérprete cuesta 0,5 µs simulados en la Pico y 0,3 µs en el ESP32. Es una
  media: el tiempo de un bucle concreto es aproximado.
- `sleep`, los temporizadores y los buses usan el tiempo simulado, que comparten con el circuito.
- El intérprete se suspende (Asyncify) cuando gasta su intervalo de co-simulación y sigue en el
  siguiente. La consola va a 115200 baudios.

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
reanudar. Tras regenerar, actualiza `MICROPYTHON_VERSION` en
`frontend/src/simulation/engines/micropython/protocol.ts` (una prueba lo comprueba).
