# ADR 0005: PLC con motor propio

- Estado: aceptada (2026-12-15)

## Contexto

OpenPLC Runtime v4 es un servicio Linux (API Flask + núcleo C++) que compila Structured Text a C++ con STruC++ y lo enlaza con GCC. No puede ejecutarse en el navegador.

## Decisión

Motor PLC propio en TypeScript dentro de un Worker (Fase 6): LD y FBD se convierten a un IR; ST se parsea y compila al mismo IR; el IR se interpreta sin `eval` ni `new Function`. Ciclo de escaneo determinista con watchdog por instrucciones. OpenPLC se usa como referencia semántica (IEC 61131-3) y se intercambia con él mediante PLCopen XML.
