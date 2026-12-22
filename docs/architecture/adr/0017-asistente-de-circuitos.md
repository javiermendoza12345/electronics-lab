# ADR 0017: Asistente que arma circuitos desde una descripción

- Estado: propuesta (2026-12-22)

## Contexto

Un modelo de lenguaje sabe elegir piezas y conexiones, pero se equivoca con coordenadas, inventa
tipos y terminales, y la aplicación no tiene servidor (ADR 0001) ni permite conexiones externas.

## Decisión

**Receta.** El modelo responde un JSON con piezas (`ref`, `type`, `props`), conexiones (`nets`, listas
de `REF.TERMINAL`), análisis y programas. Nunca da posiciones ni cables. `assistant/recipe.ts` lo
comprueba todo contra el catálogo y junta todos los problemas en un texto que sirve para la persona y
para pedir la corrección.

**Dibujo.** `place.ts` coloca cada pieza en el hueco libre con menos cable y `route.ts` traza los cables
con Dijkstra sobre la rejilla. No hay azar. Lo que no cabe se une con una etiqueta de red. `build.ts`
rehace la netlist del dibujo y falla si no coincide con la receta.

**Modelo.** El código no depende de ninguno: `draftFrom(texto)` recibe la respuesta, venga de donde
venga. Por ahora la persona copia las instrucciones en su chat y pega la respuesta, sin tocar la CSP.
Conectar un servicio con clave propia o un modelo local queda pendiente de decidir.

## Consecuencias

- Las pruebas desmontan los circuitos de la Academia y las prácticas, los montan de nuevo y comparan
  sus conexiones. Quedan fuera los de PLC y los de protoboard.
- Las instrucciones llevan el catálogo entero (unos 15 000 caracteres). A un modelo local pequeño
  habría que darle solo las piezas relacionadas.
- Una pieza nueva del catálogo entra sola en las instrucciones.
