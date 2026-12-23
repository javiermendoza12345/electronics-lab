#!/usr/bin/env bash
# Prepara lo que el compilador del navegador lee además de los programas (.wasm): cabeceras de
# GCC y avr-libc, libgcc/libc/libm, el núcleo de Arduino 1.8.6 y las bibliotecas de LIBRARIES,
# precompilados con el avr-gcc 7.3.0 nativo y las opciones del IDE de Arduino sin LTO (el LTO
# necesita un plugin del enlazador que no funciona en WebAssembly).
#
# Requisitos (Ubuntu 24.04): sudo apt-get install gcc-avr avr-libc binutils-avr git python3
# Uso: engines-build/avr-gcc/assets.sh  ->  frontend/public/engines/avr-gcc/{sysroot.tar.gzip,...}
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
OUT="$ROOT/frontend/public/engines/avr-gcc"
# Carpeta fija: los objetos guardan la ruta de su fuente, así el resultado no depende de
# dónde está el repositorio ni de un nombre temporal aleatorio (build reproducible).
WORK="$(python3 -c "import tempfile; print(tempfile.gettempdir())")/elab-avr-gcc-assets"  # = manifest.py
rm -rf "$WORK" && mkdir -p "$WORK"
trap 'rm -rf "$WORK"' EXIT
CORE_TAG=1.8.6
CORE_COMMIT=42fa4a1ea1b1b11d1cc0a60298e529d37f9d14bd

avr-gcc --version | head -1 | grep -q ' 7\.3\.0' || { echo "Se necesita avr-gcc 7.3.0" >&2; exit 1; }
GCCLIB="$(dirname "$(avr-gcc -print-libgcc-file-name)")"   # .../gcc/avr/7.3.0
GCCLIB="${GCCLIB%/avr5}"
AVRLIB=/usr/lib/avr

clone() { # carpeta repo etiqueta commit
  git -c advice.detachedHead=false clone -q --depth 1 --branch "$3" "https://github.com/$2.git" "$1"
  [[ "$(git -C "$1" rev-parse HEAD)" == "$4" ]] || { echo "Commit inesperado en $2" >&2; exit 1; }
}

clone "$WORK/core" arduino/ArduinoCore-avr "$CORE_TAG" "$CORE_COMMIT"
CORE="$WORK/core/cores/arduino"
VARIANT="$WORK/core/variants/standard"
DEFS=(-mmcu=atmega328p -DF_CPU=16000000L -DARDUINO=10819 -DARDUINO_AVR_UNO -DARDUINO_ARCH_AVR -I"$CORE" -I"$VARIANT")
CFLAGS=(-c -Os -w -std=gnu11 -ffunction-sections -fdata-sections)
CXXFLAGS=(-c -Os -w -std=gnu++11 -fpermissive -fno-exceptions -ffunction-sections -fdata-sections -fno-threadsafe-statics -Wno-error=narrowing)
SFLAGS=(-c -x assembler-with-cpp)

S="$WORK/sysroot"
mkdir -p "$S/gcc" "$S/avr" "$S/lib" "$S/arduino/core" "$S/arduino/libraries"

# Cabeceras de GCC y de avr-libc. De las io*.h de avr-libc solo hace falta la del ATmega328P.
cp -r "$GCCLIB/include" "$GCCLIB/include-fixed" "$S/gcc/"
cp -r "$AVRLIB/include" "$S/avr/"
find "$S/avr/include/avr" -name 'io?*.h' ! -name 'iom328p.h' ! -name 'io.h' -delete
# Bibliotecas de C y arranque para avr5 (ATmega328P).
cp "$GCCLIB/avr5/libgcc.a" "$AVRLIB/lib/avr5/libc.a" "$AVRLIB/lib/avr5/libm.a" \
   "$AVRLIB/lib/avr5/libatmega328p.a" "$AVRLIB/lib/avr5/crtatmega328p.o" "$S/lib/"
# Guion del enlazador que elige avr-ld para avr5 (el ld de WebAssembly no lo encuentra solo).
cp "$AVRLIB/lib/ldscripts/avr5.xn" "$S/lib/"

compile_dir() { # objetos carpeta-fuente [-I...] -> compila .c/.cpp/.S de la carpeta (no recursivo)
  local obj=$1 src=$2; shift 2
  mkdir -p "$obj"
  for f in "$src"/*.c; do [[ -f "$f" ]] && avr-gcc "${CFLAGS[@]}" "${DEFS[@]}" "$@" "$f" -o "$obj/$(basename "$f").o"; done
  for f in "$src"/*.cpp; do [[ -f "$f" ]] && avr-g++ "${CXXFLAGS[@]}" "${DEFS[@]}" "$@" "$f" -o "$obj/$(basename "$f").o"; done
  for f in "$src"/*.S; do [[ -f "$f" ]] && avr-gcc "${SFLAGS[@]}" "${DEFS[@]}" "$@" "$f" -o "$obj/$(basename "$f").o"; done
  return 0
}

# Núcleo
compile_dir "$WORK/obj/core" "$CORE"
avr-ar rcsD "$S/arduino/core.a" "$WORK"/obj/core/*.o
cp "$CORE"/*.h "$S/arduino/core/"
cp "$VARIANT/pins_arduino.h" "$S/arduino/core/"

MANIFEST="$WORK/libraries.tsv"
: > "$MANIFEST"
add_lib() { # nombre carpeta-src versión licencia origen [dependencias...]
  local name=$1 src=$2 version=$3 license=$4 origin=$5; shift 5
  local dst="$S/arduino/libraries/$name" inc=() d
  mkdir -p "$dst"
  (cd "$src" && find . -name '*.h' -not -path './examples/*' -not -path './extras/*' -not -path './.*' -exec cp --parents {} "$dst/" \;)
  for d in "$@"; do inc+=(-I"$S/arduino/libraries/$d"); done
  compile_dir "$WORK/obj/$name" "$src" -I"$src" "${inc[@]}"
  if [[ -d "$src/utility" ]]; then compile_dir "$WORK/obj/$name/utility" "$src/utility" -I"$src" -I"$src/utility" "${inc[@]}"; fi
  local objs=()
  mapfile -t objs < <(find "$WORK/obj/$name" -name '*.o' | sort)
  if (( ${#objs[@]} )); then avr-ar rcsD "$dst/lib$name.a" "${objs[@]}"; fi
  printf '%s\t%s\t%s\t%s\t%s\n' "$name" "$version" "$license" "$origin" "$*" >> "$MANIFEST"
}

# Bibliotecas del propio núcleo
for lib in Wire SPI SoftwareSerial EEPROM; do
  add_lib "$lib" "$WORK/core/libraries/$lib/src" "$CORE_TAG" LGPL-2.1-or-later "arduino/ArduinoCore-avr"
done
# Bibliotecas de LIBRARIES
grep -v '^#' "$HERE/LIBRARIES" | while read -r name repo tag commit license deps; do
  [[ -n "$name" ]] || continue
  clone "$WORK/lib-$name" "$repo" "$tag" "$commit"
  src="$WORK/lib-$name"; [[ -d "$src/src" ]] && src="$src/src"
  # Servo y Stepper traen una carpeta por arquitectura: solo la de AVR.
  if [[ -d "$src/avr" ]]; then
    cp "$src/avr/"*.cpp "$src/" 2>/dev/null || true
    cp "$src/avr/"*.h "$src/avr/" 2>/dev/null || true
    find "$src" -mindepth 1 -maxdepth 1 -type d ! -name avr -exec rm -rf {} +
  fi
  # DHT_U necesita Adafruit_Sensor, que no se incluye: solo DHT.
  [[ "$name" == DHT ]] && rm -f "$src/DHT_U.cpp" "$src/DHT_U.h"
  # De las fuentes de Adafruit_GFX (1,5 MB) solo se incluyen unas pocas.
  if [[ "$name" == Adafruit_GFX ]]; then
    rm -rf "$src/fontconvert"
    find "$src/Fonts" -name '*.h' ! -name 'FreeSans9pt7b.h' ! -name 'FreeSansBold9pt7b.h' ! -name 'FreeSans12pt7b.h' \
      ! -name 'FreeSansBold18pt7b.h' ! -name 'FreeMono9pt7b.h' ! -name 'Picopixel.h' ! -name 'TomThumb.h' -delete
  fi
  # shellcheck disable=SC2086  # deps son varias palabras.
  add_lib "$name" "$src" "$tag" "$license" "$repo" $deps
done
# Bibliotecas propias del repositorio
cp -r "$HERE/libraries/LiquidCrystal_I2C" "$WORK/lib-LiquidCrystal_I2C"
add_lib LiquidCrystal_I2C "$WORK/lib-LiquidCrystal_I2C" 1.0.0 MIT "electronics-lab" Wire

python3 "$HERE/manifest.py" > "$S/manifest.json"
mkdir -p "$OUT"
# tar reproducible: orden, fechas y dueños fijos.
tar --sort=name --mtime='2026-01-01 00:00Z' --owner=0 --group=0 --numeric-owner -C "$S" -cf - . | gzip -9n > "$OUT/sysroot.tar.gzip"
( cd "$OUT" && sha256sum -- *.mjs *.wasm.gzip sysroot*.tar.gzip > SHA256SUMS 2>/dev/null || true )
echo "sysroot: $(du -h "$OUT/sysroot.tar.gzip" | cut -f1)"
echo "Recuerda actualizar AVR_GCC_VERSION (frontend/src/simulation/engines/avr-gcc/protocol.ts): $(sha256sum "$OUT/SHA256SUMS" | cut -c1-12)"
