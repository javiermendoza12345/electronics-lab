# ADR 0007: Estado del editor y persistencia local

- Estado: propuesta en la Fase 2 (2026-12-15)

## Decisión

- El documento es el `Circuit` del esquema `elab.project`, inmutable. Todas las ediciones son funciones puras en `frontend/src/stores/circuit/operations.ts` que devuelven un circuito nuevo.
- Deshacer y rehacer guardan instantáneas (máximo 200). Como el documento es inmutable, cada instantánea comparte con la anterior todo lo que no cambió; no hace falta Immer ni comandos inversos.
- El estado del editor vive en un store de Zustand por proyecto abierto (`createEditorStore`). Selección, herramienta, trazo en curso y vista quedan fuera del historial.
- La conectividad no depende de la geometría: un cable une dos extremos (pin o unión). Conectar sobre un cable lo parte en dos con una unión. La netlist se deriva siempre con `@elab/netlist`; nunca se guarda.
- Persistencia en IndexedDB con Dexie: el `Project` completo, validado con Zod al escribir y al leer. Autoguardado 600 ms después de cada cambio y al ocultar la pestaña.
- Exportar e importar usan el mismo formato y la huella SHA-256 de la Fase 1. Importar un proyecto cuyo id ya existe crea una copia con ids nuevos; nunca sobrescribe.

## Consecuencias

- Las pruebas del editor (operaciones, historial, netlist de circuitos de prueba, ida y vuelta por IndexedDB) corren en Node sin lienzo.
- El lienzo Konva solo dibuja y traduce eventos a operaciones; durante un arrastre previsualiza aplicando `moveItems` sin tocar el historial.
- Las pruebas E2E (`e2e/`) verifican en Chromium, sobre la build de producción con CSP estricta, que el esquema dibujado con el ratón produce la netlist esperada.
