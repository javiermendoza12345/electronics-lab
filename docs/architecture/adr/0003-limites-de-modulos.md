# ADR 0003: Límites entre módulos

- Estado: aceptada (2026-12-15)

## Decisión

| Capa | Puede importar de | No puede importar |
| --- | --- | --- |
| `packages/*` (núcleo) | otros `packages/*`, `zod` | React, Konva, React Flow, Monaco, `frontend/` |
| `frontend/src/simulation/**` | `packages/*`, su propio `core` | React y librerías de UI, `modules/`, `stores/` |
| UI (`app`, `modules`, `components`, `layouts`, `stores`, `hooks`) | `frontend/src/simulation` (API pública), `packages/*` | `simulation/engines/**`, `simulation/workers/**` |

Se aplica con `no-restricted-imports` en `eslint.config.js`. Se descartó `eslint-plugin-boundaries` porque la regla nativa cubre estos límites sin otra dependencia.

## Consecuencias

Un motor nuevo se añade en `simulation/engines/<id>` y se expone en `simulation/index.ts`; la UI no cambia.
