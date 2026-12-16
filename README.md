# Electronics Lab

Laboratorio web de simulación electrónica y automatización industrial que funciona por completo en el navegador: sin cuentas, sin backend y con uso sin conexión (PWA).

## Estado

| Fase | Alcance | Estado |
| --- | --- | --- |
| 1. Arquitectura | Monorepo, esquema de proyecto, contratos de motores, netlist, ngspice WASM | Terminada |
| 2. Editor visual | Dashboard, lienzo Konva, biblioteca, cables, propiedades, IndexedDB, offline básico | Terminada |
| 3. Simulación analógica | ngspice (.op/.tran/.ac), solver MNA, instrumentos | Terminada |
| 4. Arduino | avr8js (Uno, Nano), CodeMirror 6, monitor serie, co-simulación, LED que se iluminan | Terminada |
| 5. Electrónica digital | Compuertas, biestables, contador, cronogramas, tablas de verdad | Terminada |
| 6. PLC | Ladder, FBD y ST, temporizadores y contadores, procesos visuales | Terminada |
| 7. Academia | 27 tutoriales con proyecto abrible, ejercicios corregidos por los motores y evaluación; protoboard, transistores, operacional, sensores, actuadores y LM75 (I2C) | Terminada |
| 8. PWA y optimización | Offline desde la primera visita, aviso de versión nueva, carga bajo demanda, despliegue en GitHub Pages | En revisión |

Ninguna fase avanza sin que la anterior pase sus criterios de salida en CI.

## Estructura

```text
frontend/            Aplicación React + TypeScript + Vite
  public/engines/    Motores WASM versionados (ngspice)
  src/simulation/    Contrato de motores, Workers, adaptadores
  src/stores/        Estado del editor y operaciones puras sobre el circuito
  src/modules/       Pantallas: panel de proyectos, editor de circuitos, editor de PLC y Academia
  src/storage/       Proyectos en IndexedDB (Dexie), importación y exportación
packages/
  schema/            Formato de proyecto (Zod), importación/exportación, migraciones
  netlist/           Netlist eléctrica derivada y diagnósticos de conexión
  component-sdk/     defineComponent(), registro de componentes, unidades SI
  catalog/           Catálogo de componentes (13 analógicos, 3 instrumentos, 16 lógicos y 2 placas Arduino)
  analog/            Circuito analógico intermedio, netlist SPICE y solver MNA propio
  arduino/           ATmega328P (avr8js), co-simulación con el solver MNA y ejemplos compilados
  digital/           Motor digital por eventos (0/1/X/Z), tablas de verdad y cronogramas
  plc/               PLC: compilador de ST, Ladder y FBD, intérprete con ciclo determinista y procesos
  academy/           Formato de los tutoriales y corrección de resultados con los motores
content/tutorials/   Tutoriales de la Academia como datos, verificados en CI
engines-build/       Builds reproducibles de motores WASM (Docker)
e2e/                 Pruebas de extremo a extremo (Playwright) sobre la build de producción
docs/                Arquitectura, ADRs, esquema JSON, motores
```

## Desarrollo

Requisitos: Node 22 y pnpm 10.

```bash
pnpm install
pnpm dev          # servidor de desarrollo
pnpm check        # lint + typecheck + pruebas + licencias
pnpm build        # build de producción
pnpm e2e          # pruebas E2E contra `vite preview` (PW_CHANNEL=chrome usa el Chrome instalado)
```

Build para una subruta (la que usa GitHub Pages): `ELAB_BASE=/electronics-lab/ pnpm build`.

## Despliegue

La aplicación es un sitio estático. el job `pages` de `.github/workflows/ci.yml` la publica en
GitHub Pages cuando todas las comprobaciones pasan en un push a `main`. Ver `docs/architecture/adr/0014-pwa-y-despliegue.md`.

Regenerar ngspice WASM (requiere Docker): `engines-build/ngspice/build.sh`.
Regenerar los ejemplos de Arduino (requiere `gcc-avr`, `avr-libc` y `binutils-avr`): `engines-build/arduino-examples/build.sh`.

## Licencia

MIT. Las licencias de terceros se verifican en CI (`pnpm check:licenses`). Ver `THIRD_PARTY_NOTICES.md`.
