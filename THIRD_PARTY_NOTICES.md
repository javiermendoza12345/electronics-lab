# Avisos de terceros

## ngspice

`frontend/public/engines/ngspice/` contiene ngspice 47 compilado a WebAssembly.
Fuente: https://ngspice.sourceforge.io/. Licencia: BSD-3-Clause (núcleo; el build
excluye los componentes LGPL/GPL, ver `docs/simulation/ngspice-wasm.md`).

Copyright 1985-2026 The Regents of the University of California and the ngspice
contributors. Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the conditions of the BSD-3-Clause
license are met. See the `COPYING` file of the ngspice distribution.

Partes del núcleo incluidas bajo otras licencias permisivas: `src/maths/sparse`
(MIT/Expat), `src/frontend/commands.c` y `src/spicelib/devices/dev.c` (PostgreSQL).

## ArduinoCore-avr (ejemplos de Arduino)

Los `.hex` de `packages/arduino/examples/` enlazan estáticamente el núcleo de Arduino
para AVR, versión 1.8.6 (commit `42fa4a1ea1b1b11d1cc0a60298e529d37f9d14bd`),
https://github.com/arduino/ArduinoCore-avr. Licencia: LGPL-2.1-or-later. Junto a
cada `.hex` están las fuentes del sketch, y `engines-build/arduino-examples/build.sh`
descarga esa versión exacta del núcleo y vuelve a generarlos, de modo que se pueden
volver a enlazar con una versión modificada del núcleo. Compilados con avr-gcc 7.3.0
y avr-libc (licencia BSD modificada).

## Dependencias npm

Las dependencias npm conservan sus propias licencias (MIT, ISC, Apache-2.0, BSD,
MPL-2.0); `pnpm check:licenses` las verifica contra una lista permitida.

Incluidas en la aplicación publicada (Fase 2):

| Paquete | Licencia | Uso |
| --- | --- | --- |
| React, React DOM | MIT | Interfaz |
| Konva, react-konva | MIT | Lienzo del editor |
| Zustand | MIT | Estado del editor |
| Zod | MIT | Validación del formato de proyecto |
| Dexie.js | Apache-2.0 | IndexedDB. Copyright Dexie.js contributors; se conserva su aviso de licencia en el bundle |
| Lucide React | ISC | Iconos |
| Workbox (vía vite-plugin-pwa) | MIT | Service worker para uso sin conexión |
| avr8js | MIT | Emulador del ATmega328P (Fase 4) |
| CodeMirror 6 (`codemirror`, `@codemirror/*`, `@lezer/*`) | MIT | Editor de código (Fase 4) |

Solo de desarrollo: Vite, Tailwind CSS, TypeScript, ESLint, Vitest, fake-indexeddb
(Apache-2.0) y Playwright (Apache-2.0).
