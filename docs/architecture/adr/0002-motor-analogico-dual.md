# ADR 0002: Motor analógico dual (ngspice WASM + solver MNA propio)

- Estado: aceptada (2026-12-15)

## Contexto

ngspice es la referencia de precisión, pero su API compartida necesita un hilo de fondo para pausar y reanudar la simulación. En WebAssembly sin `SharedArrayBuffer` (que exige cabeceras COOP/COEP que no todo hosting estático permite) solo puede ejecutarse de forma síncrona. La co-simulación con un microcontrolador emulado a 16 MHz necesita avanzar el circuito paso a paso miles de veces por segundo.

## Decisión

- **ngspice 47 compilado a WASM** (build propia en `engines-build/ngspice`) para análisis bajo demanda: `.op`, `.tran`, `.ac`.
- **Solver MNA propio** (Fase 3) para el modo interactivo y la co-simulación con MCU y PLC.
- Ambos consumen la misma netlist derivada; el solver MNA se valida contra ngspice en los mismos circuitos.

## Consecuencias

- Dos implementaciones que mantener, mitigado por una suite común de pruebas de precisión.
- No se usa código de Falstad CircuitJS (GPL-2).
