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

## Dependencias npm

Las dependencias npm conservan sus propias licencias (MIT, ISC, Apache-2.0, BSD,
MPL-2.0); `pnpm check:licenses` las verifica contra una lista permitida.
