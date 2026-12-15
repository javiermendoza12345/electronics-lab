#!/usr/bin/env bash
# Se ejecuta dentro del contenedor emsdk. Compila ngspice como librería
# compartida (API sharedspice) en un solo hilo, sin KLU (LGPL), sin XSPICE (tablas GPL)
# y sin OSDI, y la enlaza a un módulo ES de WebAssembly.
set -euo pipefail
cd /build/ngspice

# Parches mínimos sobre ngspice (documentados en patches/).
PATCH_DIR="${PATCH_DIR:-/build/patches}"
for p in "$PATCH_DIR"/*.patch; do
  patch -p1 < "$p"
done

# Se compila SIN -pthread: Emscripten aporta la API pthread en modo de un solo hilo
# (los mutex son no-ops y pthread_create falla). Solo se usan los comandos síncronos
# de la API compartida ("run", no "bg_run").

emconfigure ./configure \
  --with-ngshared \
  --disable-xspice --disable-osdi --disable-klu --disable-openmp \
  --disable-debug --without-x \
  CFLAGS="-O2" LDFLAGS=""

emmake make -j"$(nproc)"

# libtool genera libngspice.so como "side module" de WebAssembly, que no se puede
# enlazar estáticamente. Se enlazan directamente los mismos objetos y librerías de
# conveniencia que usa libtool para libngspice.
cd src
OBJS=$(ls .libs/libngspice_la-*.o)
LIBADD=$(make -s -f - print-libadd <<'MK'
include Makefile
print-libadd:
	@echo $(libngspice_la_LIBADD)
MK
)
ARCHIVES=""
for la in $LIBADD; do
  case "$la" in
    *.la) ARCHIVES="$ARCHIVES $(dirname "$la")/.libs/$(basename "$la" .la).a" ;;
    *) ;; # -l<lib> del sistema: las aporta Emscripten
  esac
done
[[ -n "$ARCHIVES" ]]

mkdir -p /build/dist
em++ -O2 $OBJS -Wl,--whole-archive $ARCHIVES -Wl,--no-whole-archive -lm \
  -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=createNgspice \
  -sENVIRONMENT=web,worker,node \
  -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=33554432 -sMAXIMUM_MEMORY=536870912 \
  -sALLOW_TABLE_GROWTH=1 \
  -sEXPORTED_FUNCTIONS=_ngSpice_Init,_ngSpice_Circ,_ngSpice_Command,_ngSpice_CurPlot,_ngSpice_AllVecs,_ngGet_Vec_Info,_malloc,_free \
  -sEXPORTED_RUNTIME_METHODS=addFunction,UTF8ToString,stringToUTF8,lengthBytesUTF8,HEAPF64,HEAP32,HEAPU32 \
  -o /build/dist/ngspice.mjs

ls -la /build/dist
