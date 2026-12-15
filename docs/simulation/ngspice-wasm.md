# ngspice en WebAssembly

Artefactos: `frontend/public/engines/ngspice/ngspice.{mjs,wasm}` con `SHA256SUMS`. Se regeneran con:

```bash
engines-build/ngspice/build.sh   # requiere Docker
```

## Build

- ngspice 47 (SHA-256 del tarball verificado en el `Dockerfile`), Emscripten 7.0.5 (`emscripten/emsdk:7.0.5`).
- `--with-ngshared`: API compartida (`ngSpice_Init`, `ngSpice_Circ`, `ngSpice_Command`, `ngGet_Vec_Info`...).
- Sin `-pthread`: los mutex de ngspice son no-ops y solo se usan comandos síncronos (`run`, nunca `bg_run`).
- Excluidos: KLU (LGPL-2), XSPICE (incluye tablas GPL-2+), OSDI.
- `patches/0001-build-without-xspice.patch`: ngspice 47 no compila con `--disable-xspice` por una referencia a `OPT_ENH_RSHUNT` fuera de `#ifdef XSPICE`.

## Seguridad

`validateNetlist` rechaza `.control`, `.include`, `.lib`, `.shell` y cualquier directiva fuera de una lista permitida, para que una netlist importada no ejecute comandos ni lea el sistema de archivos virtual.

## Precisión

`ngspice-engine.test.ts` compara contra soluciones analíticas: divisor (.op), carga RC (.tran, error < 0,5 %), paso bajo RC en fc (.ac, |H| = 1/√2 y −45°) y diodo con KCL.

## Licencias

Núcleo de ngspice BSD-3. Partes LGPL/GPL excluidas del build (ver arriba). Fuentes y scripts de build publicados en este repositorio.

## Reproducibilidad

El build es reproducible en entradas (tarball verificado por SHA-256, imagen emsdk fijada, parches versionados), pero no bit a bit: ngspice incrusta la fecha de compilación. `SHA256SUMS` garantiza que el artefacto publicado es el que se probó; CI lo verifica en cada ejecución.
