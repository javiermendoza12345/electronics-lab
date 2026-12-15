# ADR 0008: Simulación analógica con dos motores sobre una misma representación

- Estado: propuesta en la Fase 3 (2026-12-15)

## Decisión

- El esquema se traduce una sola vez a un circuito analógico intermedio (`@elab/analog`, `AnalogCircuit`): resistencias, condensadores, bobinas, fuentes de tensión y corriente, diodos y sondas. ngspice lo recibe como netlist SPICE (`toSpice`) y el solver MNA lo usa directamente, así que los dos motores ven exactamente el mismo circuito.
- ngspice (WASM, Worker) hace `.op`, `.tran` y `.ac`. El solver MNA propio (Worker) hace `.op` y `.tran`; está pensado para la co-simulación en tiempo real de la Fase 4. El análisis AC solo se ofrece con ngspice.
- Mismas reglas numéricas en ambos: una conductancia GMIN de 1e-12 S de cada nodo a tierra (en SPICE, `R__gminN` de 1 TΩ), transitorio con `uic` (condiciones iniciales de los componentes, sin punto de operación previo) y diodo de Shockley con IS, N y RS más GMIN de unión.
- MNA: matriz densa con eliminación gaussiana y pivoteo parcial escalado por filas; Newton-Raphson con limitación `pnjlim` y, si no converge, escalonado de fuentes. Paso fijo: Euler implícito en el primer paso y trapezoidal después.
- Instrumentos: el voltímetro es una sonda de tensión (no carga el circuito), el amperímetro una fuente de 0 V con sonda de corriente y el osciloscopio dos sondas de tensión respecto a su referencia.
- Las corrientes siguen el convenio SPICE: positivas cuando entran por el terminal `+` del elemento.
- Los errores del circuito (sin tierra, valores no válidos, componentes sin modelo) se detectan antes de llamar al motor y se muestran como diagnósticos.

## Consecuencias

- Criterio de salida verificado con pruebas: RC, RLC, diodos (1N4148, 1N4007, LED) y un rectificador de media onda coinciden con la solución analítica y entre motores dentro de tolerancia (`frontend/src/simulation/analog/cross-engine.test.ts`, que ejecuta el ngspice WASM real).
- Los modelos de diodo son aproximados para uso educativo; no incluyen capacidad de unión ni ruptura inversa.
- La matriz densa basta para circuitos educativos (decenas de nodos). Si hiciera falta, la interfaz de `DenseSystem` permite cambiarla por una dispersa sin tocar el solver.
