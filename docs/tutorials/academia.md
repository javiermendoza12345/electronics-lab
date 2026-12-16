# Academia

La Academia (Fase 7) reúne los 27 tutoriales del temario en tres niveles. Cada tutorial es un objeto de datos
(`content/tutorials/<nivel>/NN-<tema>.ts`) con:

- objetivo, nivel, materiales, descripción de componentes, pasos, código fuente (si lo hay),
  resultado esperado y errores frecuentes;
- `project`: el circuito o programa de PLC, con el mismo formato que guarda el editor; el
  botón «Abrir en el simulador» crea una copia de trabajo en IndexedDB;
- `checks`: el resultado esperado expresado como comprobaciones que se ejecutan con los
  motores reales (MNA, simulador digital, avr8js, intérprete de PLC);
- `exercises`: cada uno con sus comprobaciones y una solución de referencia (`solve`);
- `quiz`: preguntas de opción múltiple; se aprueba con el 70 %.

## Comprobaciones

`@elab/academy` (`packages/academy`) define los tipos de comprobación y `verifyProject()`:

| Tipo | Motor | Qué mide |
| --- | --- | --- |
| `reading` | MNA (.op o transitorio) | Lectura de un voltímetro o amperímetro, opcionalmente en un instante |
| `led` | MNA (.op) | LED encendido (más de 1 mA) o apagado |
| `actuator` | MNA (.op) | Velocidad de un motor (rpm) o tensión de un zumbador |
| `logic`, `hex`, `truth-table` | Digital por eventos | Sonda, visualizador o columna de la tabla de verdad |
| `arduino` | avr8js + MNA en tiempo real | Guion: tiempo, pulsadores, potenciómetros, sensores, monitor serie, pines, LED, instrumentos, actuadores |
| `plc` | Intérprete de PLC + proceso | Guion: tiempo, mandos del operador, salidas y magnitudes del proceso |

Los componentes se nombran por id o por su referencia visible (`VM2`), así un ejercicio puede
pedir un instrumento que el alumno añade. En el navegador, la corrección corre en un Worker
(`academy.worker.ts`) con un límite de 60 s.

## Criterio de salida en CI

`content/tutorials/tutorials.test.ts` comprueba para cada tutorial que su proyecto pasa la
validación del esquema, que su resultado esperado se cumple con los motores y que cada ejercicio
empieza sin resolver y se resuelve con su solución. `e2e/academy.spec.ts` abre todos los
tutoriales en el simulador desde su lección y corrige un ejercicio en el navegador.

## Sketches de Arduino

Los tutoriales usan los ejemplos de `packages/arduino/examples`, compilados con
`engines-build/arduino-examples/build.sh` (avr-gcc 7.3.0, ArduinoCore-avr 1.8.6). La Fase 7
añade `pwm-niveles` e `interrupcion`.

## Pendiente

Seis tutoriales del temario necesitan componentes que aún no existen en el catálogo: protoboard,
transistores, sensores, actuadores, amplificadores operacionales e I2C/SPI.
