#!/usr/bin/env bash
# Construye cc1plus, as, ld y objcopy para AVR en WebAssembly con Docker.
# Requisitos: Docker y curl. Unos 30-40 min con 4 núcleos.
# Uso: engines-build/avr-gcc/build.sh [paso]   (pasos de compile.sh; por defecto, all)
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
"$HERE/fetch.sh"
# Las descargas de apt dentro de la imagen usan el proxy del host, si lo hay.
docker build --network host --build-arg http_proxy="${http_proxy:-${HTTP_PROXY:-}}" \
  --build-arg https_proxy="${https_proxy:-${HTTPS_PROXY:-}}" -t elab-avr-gcc-wasm "$HERE"
docker run --rm -u "$(id -u):$(id -g)" -v "$HERE:/w" elab-avr-gcc-wasm bash /w/compile.sh "${1:-all}"
echo "Compilado en $HERE/out"

# Se publica en la aplicación: los .wasm comprimidos (el navegador los descomprime con
# DecompressionStream; así ocupan lo mismo en cualquier servidor y en la caché sin conexión).
DEST="$HERE/../../frontend/public/engines/avr-gcc"
mkdir -p "$DEST"
for t in cc1plus as ld objcopy; do
  [[ -f "$HERE/out/$t.wasm" ]] || continue
  cp "$HERE/out/$t.mjs" "$DEST/$t.mjs"
  gzip -9n -c "$HERE/out/$t.wasm" > "$DEST/$t.wasm.gzip"
done
( cd "$DEST" && sha256sum -- *.mjs *.wasm.gzip sysroot*.tar.gzip > SHA256SUMS 2>/dev/null || true )
echo "Publicado en $DEST. Recuerda actualizar AVR_GCC_VERSION (frontend/src/simulation/engines/avr-gcc/protocol.ts): $(sha256sum "$DEST/SHA256SUMS" | cut -c1-12)"
