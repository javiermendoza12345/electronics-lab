# ADR 0006: Placas soportadas

- Estado: aceptada (2026-12-15)

## Decisión

| Placa | Motor | Estado |
| --- | --- | --- |
| Arduino Uno, Nano | avr8js (MIT) | Fase 4 |
| Arduino Mega | avr8js | Solo tras pruebas propias de timers 3-5, USART1-3 y flash de 256 KB |
| Raspberry Pi Pico | rp2040js (MIT), MicroPython y `.uf2` | Posterior a Fase 4 |
| ESP32 | Ninguno | No disponible: no existe emulador abierto que corra en el navegador sin servidor. Revisión al inicio de Fase 4 |

Compilación Arduino: carga de `.hex` siempre disponible; compilador avr-gcc WASM como descarga opcional (~55 MB) con aviso y caché offline.

Una placa no se declara compatible hasta que su arquitectura y periféricos tienen pruebas.
