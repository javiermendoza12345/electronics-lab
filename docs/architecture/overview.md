# Arquitectura

Análisis completo y aprobado: documento "Electronics Lab: análisis técnico previo (Fase 0)" (2026-12-15). Este archivo resume lo que el código implementa.

## Capas

1. **Presentación** (`frontend/src/app`, `modules`, `components`, `layouts`): React, Konva, Monaco. Nunca ejecuta simulación.
2. **Lógica de negocio** (`frontend/src/stores`, `packages/netlist`, `packages/component-sdk`): estado, netlist derivada, diagnósticos, registro de componentes.
3. **Simulación** (`frontend/src/simulation`): contrato `SimulationEngine`, un Worker por motor, `EngineClient` en el hilo principal.
4. **Persistencia** (`frontend/src/storage`, `packages/schema`): Dexie, importación y exportación validadas.

## Modelo de datos

- `ComponentDefinition` (código, `packages/component-sdk`): pines, propiedades, símbolo, modelos por motor, reglas de conexión.
- `ComponentInstance`, `Wire`, `Junction`, `NetLabel`, `Circuit`, `Project` (datos del usuario, `packages/schema`).
- `Netlist` (derivada, nunca persistida, `packages/netlist`): conectividad solo por cables, uniones y etiquetas; la geometría no interviene.

## Editor

Ver `docs/architecture/editor.md` (Fase 2).

## Decisiones

Ver `docs/architecture/adr/`.
