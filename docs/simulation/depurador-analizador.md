# Depurador y analizador lógico

## Depurador

- **Arduino**: el sketch se compila aparte con `-O0 -gdwarf-4` (el núcleo y las bibliotecas siguen
  optimizados) y ese programa no sustituye al `.hex` del proyecto. `compiler/dwarf.ts` lee del ELF
  las líneas, funciones, tipos y variables; `avr-debugger.ts` detiene la CPU y recorre los marcos.
- **MicroPython**: el port avisa en cada línea nueva de cada marco (`port/elab.c`) y entrega las
  variables y la pila.
- Al detenerse una placa se detiene el tiempo de todo el circuito. Los puntos de parada no se
  guardan en el proyecto.

## Analizador lógico

- La placa publica cada flanco con su instante exacto, no muestreado (`logic/capture.ts`), solo
  mientras su pestaña está abierta.
- `logic/decoders.ts` decodifica UART (con detección de velocidad), I2C y SPI (modos 0 a 3) con
  funciones puras; `logic/export.ts` escribe CSV y VCD.
