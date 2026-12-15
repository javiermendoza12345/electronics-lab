# Electronics Lab

Laboratorio web de simulación electrónica y automatización industrial que funciona por completo en el navegador: sin cuentas, sin backend y con uso sin conexión (PWA).

## Estado

| Fase | Alcance | Estado |
| --- | --- | --- |
| 1. Arquitectura | Monorepo, esquema de proyecto, contratos de motores, netlist, ngspice WASM | En revisión |
| 2. Editor visual | Dashboard, lienzo Konva, biblioteca, cables, propiedades, IndexedDB | Pendiente |
| 3. Simulación analógica | ngspice (.op/.tran/.ac), solver MNA, instrumentos | Pendiente |
| 4. Arduino | avr8js, Monaco, monitor serial, co-simulación | Pendiente |
| 5. Electrónica digital | Compuertas, secuencial, cronogramas | Pendiente |
| 6. PLC | Ladder, FBD, ST, temporizadores, procesos | Pendiente |
| 7. Academia | Tutoriales interactivos | Pendiente |
| 8. PWA y optimización | Offline, rendimiento, E2E | Pendiente |

Ninguna fase avanza sin que la anterior pase sus criterios de salida en CI.

## Estructura

```text
frontend/            Aplicación React + TypeScript + Vite
  public/engines/    Motores WASM versionados (ngspice)
  src/simulation/    Contrato de motores, Workers, adaptadores
packages/
  schema/            Formato de proyecto (Zod), importación/exportación, migraciones
  netlist/           Netlist eléctrica derivada y diagnósticos de conexión
  component-sdk/     defineComponent() y registro de componentes
content/tutorials/   Tutoriales como datos (Fase 7)
engines-build/       Builds reproducibles de motores WASM (Docker)
docs/                Arquitectura, ADRs, esquema JSON, motores
```

## Desarrollo

Requisitos: Node 22 y pnpm 10.

```bash
pnpm install
pnpm dev          # servidor de desarrollo
pnpm check        # lint + typecheck + pruebas + licencias
pnpm build        # build de producción
```

Regenerar ngspice WASM (requiere Docker): `engines-build/ngspice/build.sh`.

## Licencia

MIT. Las licencias de terceros se verifican en CI (`pnpm check:licenses`). Ver `THIRD_PARTY_NOTICES.md`.
