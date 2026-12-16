# ADR 0011: Ladder, FBD y ST sobre un mismo árbol sintáctico y una máquina de pila

- Estado: aceptada (2026-12-16)
- Desarrolla: ADR 0005

## Contexto

La Fase 6 tiene que ejecutar programas en Ladder, FBD y Texto Estructurado en el navegador, sin `eval` (la CSP lo prohíbe y el brief pide no ejecutar código arbitrario sin restricciones), con temporizadores, contadores y un ciclo de escaneo determinista.

## Decisión

- **Un solo compilador**: Ladder y FBD se traducen al árbol sintáctico de ST. El compilador de ST comprueba tipos y genera código para una máquina de pila. Así los tres lenguajes comparten semántica, mensajes de error y pruebas.
- **Ladder en rejilla** (8 columnas, hasta 8 ramas por escalón, uniones verticales en los bordes de celda), como los editores de los autómatas reales. Es fácil de editar con ratón y teclado y de compilar sin ambigüedades.
- **FBD** con orden de ejecución por dependencias entre bloques de función. Las realimentaciones entre compuertas son un error; a través de un bloque de función leen el ciclo anterior.
- **Intérprete** con un presupuesto de instrucciones por ciclo (perro guardián). Una división entera por cero para el PLC.
- **Tiempo del PLC** = ciclos × periodo, independiente del reloj real: las pruebas reproducen exactamente lo que pasa en el navegador.
- **Procesos visuales** como modelos en TypeScript que avanzan en el mismo Worker, a la vez que el PLC.

## Consecuencias

- Los tres ejemplos de cada proceso se prueban entre sí: si un lenguaje se desvía, la prueba lo detecta.
- El proyecto guarda los tres programas (`plc.st`, `plc.rungs`, `plc.blocks` y `plc.wires`) y el lenguaje activo; el esquema añade `plc` como campo opcional, sin cambiar `formatVersion`.
- Las funciones y bloques de función del usuario y PLCopen XML quedan para una fase posterior.
