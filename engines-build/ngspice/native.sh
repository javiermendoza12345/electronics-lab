#!/usr/bin/env bash
# Prepara el ejecutable nativo de ngspice que lleva la versión de escritorio, en
# desktop/src-tauri/ngspice/. Es la misma versión que la de WebAssembly.
#
# - Linux y macOS: se compila de la fuente oficial, sin KLU, XSPICE ni OSDI.
# - Windows (Git Bash): se extrae ngspice_con.exe del paquete oficial.
#
# En los dos casos se comprueba el SHA-256 de lo descargado.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="$HERE/../../desktop/src-tauri/ngspice"
VERSION=47
SOURCE_SHA256=894e649651f1838a14095e5a5439e7d3aa63e87ede14d283173fda4fcdef675f
WINDOWS_SHA256=59225971bd68cdd1199443649aa4615a9e6d684933f205ab49006a3942518f5a
BASE="https://sourceforge.net/projects/ngspice/files/ng-spice-rework/$VERSION"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

fetch() { # archivo sha256
  local file="$1" sha="$2" actual
  curl -fsSL --retry 4 --proto =https --proto-redir =https -o "$WORK/$file" "$BASE/$file/download"
  if command -v sha256sum >/dev/null; then actual="$(sha256sum < "$WORK/$file")"; else actual="$(shasum -a 256 < "$WORK/$file")"; fi
  if [[ "${actual%% *}" != "$sha" ]]; then
    echo "SHA-256 inesperado en $file: ${actual%% *}" >&2
    exit 1
  fi
  return 0
}

mkdir -p "$OUT"
case "$(uname -s)" in
  MINGW* | MSYS* | CYGWIN*)
    fetch "ngspice-${VERSION}_64.7z" "$WINDOWS_SHA256"
    7z x -y -o"$WORK/win" "$WORK/ngspice-${VERSION}_64.7z" >/dev/null
    cp "$WORK/win/Spice64/bin/ngspice_con.exe" "$OUT/ngspice.exe"
    # Bibliotecas que necesita el ejecutable (OpenMP y el entorno de Visual C++).
    find "$WORK/win/Spice64/bin" -maxdepth 1 -iname '*.dll' -exec cp {} "$OUT/" \;
    ;;
  *)
    fetch "ngspice-$VERSION.tar.gz" "$SOURCE_SHA256"
    tar -xzf "$WORK/ngspice-$VERSION.tar.gz" -C "$WORK"
    cd "$WORK/ngspice-$VERSION"
    for p in "$HERE"/patches/*.patch; do patch -p1 < "$p"; done
    ./configure --disable-xspice --disable-osdi --disable-klu --disable-openmp --disable-debug \
      --without-x --with-readline=no --with-fftw3=no CFLAGS="-O2"
    make -j"$(getconf _NPROCESSORS_ONLN)"
    cp src/ngspice "$OUT/ngspice"
    strip "$OUT/ngspice"
    ;;
esac
ls -la "$OUT"
