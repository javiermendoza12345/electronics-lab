#!/usr/bin/env bash
# Construye MicroPython 1.26.1 en WebAssembly con Docker (unos 2 min con 4 núcleos) y lo
# publica en frontend/public/engines/micropython. Requisitos: Docker, curl y python3.
# Con --stats hace en build-stats/ la versión que cuenta lo que se cobra (calibration/README.md).
set -euo pipefail
ARGS=(BUILD=/w/build)
if [[ "${1:-}" == --stats ]]; then
  shift
  ARGS=(BUILD=/w/build-stats CFLAGS_EXTRA=-DELAB_STATS)
fi
HERE="$(cd "$(dirname "$0")" && pwd)"
[[ -f "$HERE/src/py/vm.c" ]] || "$HERE/fetch.sh"
docker run --rm -u "$(id -u):$(id -g)" -e EM_CACHE=/tmp/emcache -v "$HERE:/w" -w /w/port emscripten/emsdk:4.0.10 bash -euc '
  # El recolector de basura busca punteros en la pila, así que antes de cada llamada hay que
  # volcarlos ahí (--spill-pointers). Tiene que hacerse antes de --asyncify: si se hace
  # después (como con BINARYEN_EXTRA_PASSES), los marcos se mueven al reanudar y se pisan.
  export EM_BINARYEN_ROOT=/tmp/binaryen
  mkdir -p /tmp/binaryen/bin
  ln -s /emsdk/upstream/bin/* /tmp/binaryen/bin/
  rm /tmp/binaryen/bin/wasm-opt
  printf "%s\n" "#!/bin/bash" "args=(); for a; do [[ \$a == --asyncify ]] && args+=(--spill-pointers); args+=(\"\$a\"); done" "exec /emsdk/upstream/bin/wasm-opt \"\${args[@]}\"" > /tmp/binaryen/bin/wasm-opt
  chmod +x /tmp/binaryen/bin/wasm-opt
  make -j"$(nproc)" TOP=/w/src PYTHON=python3 "$@"' _ "${ARGS[@]}" "$@"
[[ "${ARGS[0]}" == BUILD=/w/build ]] || exit 0
# asyncio está escrito en Python: se carga como un archivo más de la placa.
LIB="$HERE/../../packages/arduino/src/micropython/lib/asyncio"
mkdir -p "$LIB"
cp "$HERE"/src/extmod/asyncio/{__init__,core,event,funcs,lock,stream}.py "$LIB/"
DEST="$HERE/../../frontend/public/engines/micropython"
mkdir -p "$DEST"
cp "$HERE/build/micropython.mjs" "$DEST/micropython.mjs"
gzip -9n -c "$HERE/build/micropython.wasm" > "$DEST/micropython.wasm.gzip"
cp "$HERE/src/LICENSE" "$DEST/LICENSE.txt"
( cd "$DEST" && sha256sum -- micropython.mjs micropython.wasm.gzip > SHA256SUMS )
echo "Publicado en $DEST. Actualiza MICROPYTHON_VERSION (frontend/src/simulation/engines/micropython/protocol.ts): $(sha256sum "$DEST/SHA256SUMS" | cut -c1-12)"
