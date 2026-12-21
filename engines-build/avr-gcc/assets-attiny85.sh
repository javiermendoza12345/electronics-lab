#!/usr/bin/env bash
# Sysroot del ATtiny85 (8 MHz interno): lo que cambia respecto al del ATmega328P de assets.sh.
# Usa el núcleo de Arduino 1.8.6 del paquete arduino-core-avr y la variante de attiny85/.
#
# Requisitos (Ubuntu 24.04): sudo apt-get install gcc-avr avr-libc binutils-avr arduino-core-avr python3
# Uso: engines-build/avr-gcc/assets-attiny85.sh  ->  frontend/public/engines/avr-gcc/sysroot-attiny85.tar.gzip
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="$HERE/../../frontend/public/engines/avr-gcc"
WORK="$(python3 -c "import tempfile; print(tempfile.gettempdir())")/elab-avr-gcc-attiny85"
rm -rf "$WORK" && mkdir -p "$WORK"
trap 'rm -rf "$WORK"' EXIT
AVR=/usr/share/arduino/hardware/arduino/avr
avr-gcc --version | head -1 | grep -q ' 7\.3\.0' || { echo "Se necesita avr-gcc 7.3.0" >&2; exit 1; }
grep -q '^version=1.8.6' "$AVR/platform.txt" || { echo "Se necesita el núcleo de Arduino 1.8.6" >&2; exit 1; }
GCCLIB="$(dirname "$(avr-gcc -print-libgcc-file-name)")"
AVRLIB=/usr/lib/avr

cp -r "$AVR/cores/arduino" "$WORK/core"
cp "$HERE/attiny85/Tone.cpp" "$WORK/core/"
cp "$HERE/attiny85/pins_arduino.h" "$WORK/core/"
DEFS=(-mmcu=attiny85 -DF_CPU=8000000L -DARDUINO=10819 -DARDUINO_AVR_ATTINYX5 -DARDUINO_ARCH_AVR -I"$WORK/core")
CFLAGS=(-c -Os -w -std=gnu11 -ffunction-sections -fdata-sections)
CXXFLAGS=(-c -Os -w -std=gnu++11 -fpermissive -fno-exceptions -ffunction-sections -fdata-sections -fno-threadsafe-statics -Wno-error=narrowing)

S="$WORK/sysroot"
mkdir -p "$S/lib" "$S/avr/include/avr" "$S/arduino/core" "$S/arduino/libraries"
cp "$AVRLIB/include/avr/iotnx5.h" "$AVRLIB/include/avr/iotn85.h" "$S/avr/include/avr/"
cp "$GCCLIB/avr25/libgcc.a" "$AVRLIB/lib/avr25/libc.a" "$AVRLIB/lib/avr25/libm.a" \
   "$AVRLIB/lib/avr25/libattiny85.a" "$AVRLIB/lib/avr25/crtattiny85.o" "$AVRLIB/lib/ldscripts/avr25.xn" "$S/lib/"
cp "$HERE/attiny85/pins_arduino.h" "$S/arduino/core/"

compile_dir() { # objetos carpeta-fuente
  mkdir -p "$1"
  for f in "$2"/*.c; do [[ -f "$f" ]] && avr-gcc "${CFLAGS[@]}" "${DEFS[@]}" -I"$2" "$f" -o "$1/$(basename "$f").o"; done
  for f in "$2"/*.cpp; do [[ -f "$f" ]] && avr-g++ "${CXXFLAGS[@]}" "${DEFS[@]}" -I"$2" "$f" -o "$1/$(basename "$f").o"; done
  for f in "$2"/*.S; do [[ -f "$f" ]] && avr-gcc -c -x assembler-with-cpp "${DEFS[@]}" "$f" -o "$1/$(basename "$f").o"; done
  return 0
}
compile_dir "$WORK/obj/core" "$WORK/core"
avr-ar rcsD "$S/arduino/core.a" "$WORK"/obj/core/*.o
for lib in SoftwareSerial EEPROM; do
  mkdir -p "$S/arduino/libraries/$lib"
  cp "$AVR/libraries/$lib/src/"*.h "$S/arduino/libraries/$lib/"
  compile_dir "$WORK/obj/$lib" "$AVR/libraries/$lib/src"
  objs=("$WORK/obj/$lib"/*.o)
  [[ -f "${objs[0]}" ]] && avr-ar rcsD "$S/arduino/libraries/$lib/lib$lib.a" "${objs[@]}"
done
cat > "$S/manifest.json" <<'J'
{"format":1,"core":"ArduinoCore-avr 1.8.6 (ATtiny85, 8 MHz)","compiler":"avr-gcc 7.3.0","libraries":[
{"name":"SoftwareSerial","version":"1.8.6","license":"LGPL-2.1-or-later","source":"arduino/ArduinoCore-avr","headers":["SoftwareSerial.h"],"archive":"libSoftwareSerial.a","depends":[]},
{"name":"EEPROM","version":"1.8.6","license":"LGPL-2.1-or-later","source":"arduino/ArduinoCore-avr","headers":["EEPROM.h"],"archive":null,"depends":[]}]}
J
mkdir -p "$OUT"
tar --sort=name --mtime='2026-01-01 00:00Z' --owner=0 --group=0 --numeric-owner -C "$S" -cf - . | gzip -9n > "$OUT/sysroot-attiny85.tar.gzip"
( cd "$OUT" && sha256sum -- *.mjs *.wasm.gzip sysroot*.tar.gzip > SHA256SUMS )
echo "sysroot: $(du -h "$OUT/sysroot-attiny85.tar.gzip" | cut -f1)"
echo "Recuerda actualizar AVR_GCC_VERSION: $(sha256sum "$OUT/SHA256SUMS" | cut -c1-12)"
