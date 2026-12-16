# ADR 0010: Motor digital por eventos

- Estado: aceptada (2026-12-16)

## Contexto

La Fase 5 tiene que simular compuertas, biestables y contadores, con cronogramas y tablas de verdad, en el navegador y sin servidor. El criterio de salida es un contador de 4 bits y biestables validados contra su tabla de verdad.

## Decisión

- **Motor propio por eventos** en TypeScript (`@elab/digital`), sin dependencias: cola de eventos en un montículo binario, tiempo entero en nanosegundos, retardo inercial por pin de salida.
- **Lógica 0/1/X/Z**. X se propaga de forma conservadora (un 0 en una AND manda sobre X), así que un circuito nunca muestra un valor que no está determinado.
- **Modelos de comportamiento** para biestables y contador, en lugar de construirlos con compuertas: son más rápidos, se prueban contra su tabla característica y no dependen de carreras internas.
- **Un Worker por simulación**, igual que los motores analógicos, con el análisis `event` del contrato de motores y su límite de recursos como límite de eventos.
- **Tabla de verdad por enumeración**: solo para circuitos combinacionales de hasta 10 entradas; con memoria o relojes se explica que hay que usar el cronograma.
- La simulación mixta analógica-digital queda fuera: un circuito con los dos tipos de componentes da un error explicado.

## Consecuencias

- La netlist no exige tierra en circuitos solo lógicos.
- El esquema del proyecto añade el análisis `digital` con su tiempo final (máximo 10 s); no cambia `formatVersion` porque es un campo opcional nuevo.
- Los componentes lógicos llevan solo modelo `digital`: en los análisis analógicos dan el error de componente sin modelo analógico.
