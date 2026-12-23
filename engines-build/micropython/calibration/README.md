# Calibración de los tiempos de MicroPython

El simulador ejecuta MicroPython en WebAssembly, sin emular el procesador. Para que cada programa
tarde lo que en la placa, el intérprete descuenta un coste por cada bytecode y por cada operación
interna (`ELAB_CHARGE`, en `port/mpconfigport.h` y `patch.sh`). Esos costes salen de aquí.

1. **Programas.** `corpus.py` tiene 164 programas cortos para el ajuste y 15 completos, que no
   intervienen en él, para comprobarlo. `programs.py` los escribe en tandas.
2. **Placa.** Los mismos programas se miden en el firmware 1.26.1 compilado de sus fuentes:
   - Pico: `run-pico.mjs`, con rp2040js y una caché de flash como la del RP2040.
   - ESP32: `run-esp32.py`, con el QEMU de Espressif a 8 ns por instrucción.
3. **Simulador.** `../build.sh --stats` hace una versión que cuenta lo que se cobra y `stats.mjs`
   anota cuántas veces ocurre cada cosa en cada programa.
4. **Ajuste.** `fit.py` busca los costes que mejor explican los tiempos y escribe
   `packages/arduino/src/micropython/engine-costs.ts`. Los del hardware (pines, buses, consola) se
   miden igual y están a mano en `costs.ts`.

```bash
python3 programs.py /tmp/placa board && python3 programs.py /tmp/simulador stats
node run-pico.mjs firmware.bin bootrom.mjs /tmp/placa/00.py > /tmp/medidas/pico_00.txt   # y las demás
python3 run-esp32.py flash.bin /tmp/placa/00.py > /tmp/medidas/esp_00.txt                # en espressif/idf:v5.4.2
node stats.mjs /tmp/simulador /tmp/stats.json
python3 fit.py /tmp/stats.json /tmp/medidas ../../../packages/arduino/src/micropython/engine-costs.ts
```

## Contraste con placas de verdad

Los emuladores se corrigen con un factor (1,05 en la Pico y 1,2 en el ESP32) sacado de medidas
publicadas por otros:

| Programa | Emulador | Placa | Fuente |
| --- | --- | --- | --- |
| Pico, `while True: led.toggle()` | 5,75 µs | 6,0 µs (83 kHz) | [comp.sys.raspberry-pi](https://groups.google.com/g/comp.sys.raspberry-pi/c/IQOMElzZ9ro) |
| Pico, ordenar una lista, por comparación | 13,2 µs | 13,9 µs | [Miguel Grinberg](https://blog.miguelgrinberg.com/post/benchmarking-micropython) |
| Pico, Fibonacci con enteros largos | 25,3 s | 31,3 s | ídem |
| Pico, latencia de una interrupción | 28 µs | 34 µs | [micropython #12430](https://github.com/orgs/micropython/discussions/12430) |
| ESP32-S3, ordenar una lista, por comparación | 7,7 µs | 9,5 µs | Miguel Grinberg |
| ESP32-S3, Fibonacci recursivo, por llamada | 9,7 µs | 11,5 µs | ídem |
| ESP32-S3, Fibonacci con enteros largos | 9,7 s | 10,0 s | ídem |

## Resultado

Error de los 15 programas de comprobación frente a los tiempos de referencia (×1 es exacto):

| | Típico | 9 de cada 10 | Peor |
| --- | --- | --- | --- |
| Pico, coste fijo de antes | ×3,79 | ×12,7 | ×63 |
| Pico, ahora | ×1,10 | ×1,28 | ×1,45 |
| ESP32, coste fijo de antes | ×3,20 | ×7,2 | ×22 |
| ESP32, ahora | ×1,08 | ×1,20 | ×1,46 |

Una operación suelta puede desviarse más: la peor de las 164 del ajuste es `str.find` en la Pico, que
sale el doble de rápida.

Límites:

- No hay medidas de un ESP32 original; se supone que rinde como un S3 a la misma frecuencia (160 MHz).
- En programas con muchas llamadas y objetos la Pico real puede ser hasta un 50 % más lenta: es la
  diferencia con las [puntuaciones de perf_bench](https://github.com/micropython/micropython/pull/19352)
  de una versión posterior.
- El conversor y el SPI del ESP32 y el I2C de la Pico no se pueden medir así: son estimaciones.
