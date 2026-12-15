#!/usr/bin/env bash
# Construye ngspice.wasm con Docker y copia el resultado a frontend/public/engines/ngspice/.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="$HERE/../../frontend/public/engines/ngspice"
NGSPICE_VERSION=47
TARBALL="$HERE/ngspice-$NGSPICE_VERSION.tar.gz"
# La descarga se hace en el host (usa su configuración de proxy/certificados);
# el Dockerfile verifica el SHA-256 antes de compilar.
if [[ ! -f "$TARBALL" ]]; then
  curl -fsSL --proto =https --proto-redir =https -o "$TARBALL" "https://sourceforge.net/projects/ngspice/files/ng-spice-rework/$NGSPICE_VERSION/ngspice-$NGSPICE_VERSION.tar.gz/download"
fi
docker build --build-arg NGSPICE_VERSION="$NGSPICE_VERSION" -t elab-ngspice-wasm "$HERE"
mkdir -p "$OUT"
CID=$(docker create elab-ngspice-wasm)
docker cp "$CID:/build/dist/ngspice.mjs" "$OUT/ngspice.mjs"
docker cp "$CID:/build/dist/ngspice.wasm" "$OUT/ngspice.wasm"
docker rm "$CID" >/dev/null
( cd "$OUT" && sha256sum ngspice.mjs ngspice.wasm > SHA256SUMS )
echo "OK -> $OUT"
