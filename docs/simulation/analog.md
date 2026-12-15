# Simulación analógica (Fase 3)

## Flujo

1. El editor deriva la netlist (`@elab/netlist`) del esquema actual.
2. `lowerToAnalog` la traduce al circuito intermedio `AnalogCircuit` usando el modelo `analog` de cada componente del catálogo. Si hay diagnósticos de error, la simulación no empieza y se muestran.
3. `AnalogSimulator` (`frontend/src/simulation/analog/simulator.ts`) la envía al motor elegido, cada uno en su Web Worker:
   - **ngspice**: `toSpice` genera la netlist SPICE (visible en el panel), el Worker la ejecuta y `fromSpice` devuelve los vectores por id de red y nombre de elemento.
   - **MNA**: `mnaOperatingPoint` o `mnaTransient` sobre el mismo circuito.
4. El panel de simulación muestra tablas (punto de operación), formas de onda (transitorio) o diagramas de Bode (AC). Las lecturas de voltímetros, amperímetros y osciloscopios aparecen también en el esquema y las tensiones de red en la netlist, mientras el circuito no cambie.

## Componentes y modelos

| Componente | Elemento | Notas |
| --- | --- | --- |
| Resistencia | R | |
| Potenciómetro | 2 × R | Dividido según la posición del cursor (mínimo 1 mΩ por tramo) |
| Condensador (y electrolítico) | C | Tensión inicial como condición `uic` |
| Bobina | L | Corriente inicial como condición `uic` |
| Fuente de tensión continua / alterna | V | La alterna es `SIN(offset amplitud frecuencia 0 0 fase)` y `AC amplitud fase` |
| Fuente de corriente continua | I | |
| Diodo | D | 1N4148 (IS 2,52 nA, N 1,752, RS 0,568 Ω) y 1N4007 (IS 7,03 nA, N 1,81, RS 0,034 Ω) |
| LED | D | Rojo 1,8 V, verde 2,1 V, amarillo 2,0 V, azul y blanco 3,0 V a 10 mA (N 2, RS 2 Ω) |
| Interruptor | R / nada | Cerrado: 1 mΩ. Abierto: sin elemento |
| Voltímetro | sonda | No carga el circuito |
| Amperímetro | V de 0 V | Mide la corriente que entra por `+` |
| Osciloscopio | 2 sondas | CH1 y CH2 respecto a la referencia |

## Límites

- Transitorio de paso fijo con un máximo de 200 000 puntos.
- AC solo con ngspice (de 1 a 1000 puntos por década).
- Sin ruptura inversa ni capacidad de unión en los diodos.

## Pruebas

- `packages/analog/src/analog.test.ts`: solver MNA frente a soluciones analíticas, traducción del esquema y netlist SPICE exacta.
- `frontend/src/simulation/analog/cross-engine.test.ts`: ngspice WASM real frente a MNA y frente a la solución analítica (RC, RLC, diodos, rectificador, filtro AC).
- `e2e/simulation.spec.ts`: el circuito dibujado con el ratón se simula en el navegador con los dos motores.
