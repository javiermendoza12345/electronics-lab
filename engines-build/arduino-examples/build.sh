#!/usr/bin/env bash
# Compila los ejemplos Arduino incluidos (packages/arduino/examples/*/*.ino) a .hex para
# ATmega328P a 16 MHz (Arduino Uno y Nano), con el mismo compilador y las mismas
# opciones que el IDE de Arduino 1.8.x: avr-gcc 7.3.0 y ArduinoCore-avr 1.8.6.
#
# Requisitos (Ubuntu 24.04): sudo apt-get install gcc-avr avr-libc binutils-avr git
# Uso: engines-build/arduino-examples/build.sh
set -euo pipefail

CORE_TAG=1.8.6
CORE_COMMIT=42fa4a1ea1b1b11d1cc0a60298e529d37f9d14bd
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
EXAMPLES="$ROOT/packages/arduino/examples"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

avr-gcc --version | head -1 | grep -q ' 7\.3\.0' || { echo "Se necesita avr-gcc 7.3.0" >&2; exit 1; }

git -c advice.detachedHead=false clone -q --depth 1 --branch "$CORE_TAG" https://github.com/arduino/ArduinoCore-avr.git "$WORK/core"
[[ "$(git -C "$WORK/core" rev-parse HEAD)" == "$CORE_COMMIT" ]] || { echo "Commit del núcleo inesperado" >&2; exit 1; }

CORE="$WORK/core/cores/arduino"
VARIANT="$WORK/core/variants/standard"
DEFS=(-mmcu=atmega328p -DF_CPU=16000000L -DARDUINO=10819 -DARDUINO_AVR_UNO -DARDUINO_ARCH_AVR -I"$CORE" -I"$VARIANT")
CFLAGS=(-c -Os -w -std=gnu11 -ffunction-sections -fdata-sections -flto -fno-fat-lto-objects)
CXXFLAGS=(-c -Os -w -std=gnu++11 -fpermissive -fno-exceptions -ffunction-sections -fdata-sections -fno-threadsafe-statics -Wno-error=narrowing -flto)
SFLAGS=(-c -x assembler-with-cpp -flto)

# Núcleo: se compila una vez y se archiva, como hace el IDE.
mkdir -p "$WORK/obj"
for f in "$CORE"/*.c; do avr-gcc "${CFLAGS[@]}" "${DEFS[@]}" "$f" -o "$WORK/obj/$(basename "$f").o"; done
for f in "$CORE"/*.cpp; do avr-g++ "${CXXFLAGS[@]}" "${DEFS[@]}" "$f" -o "$WORK/obj/$(basename "$f").o"; done
for f in "$CORE"/*.S; do avr-gcc "${SFLAGS[@]}" "${DEFS[@]}" "$f" -o "$WORK/obj/$(basename "$f").o"; done
avr-gcc-ar rcs "$WORK/core.a" "$WORK"/obj/*.o

for dir in "$EXAMPLES"/*/; do
  name="$(basename "$dir")"
  ino="$dir/$name.ino"
  [[ -f "$ino" ]] || continue
  # Como el IDE: se antepone Arduino.h. Los ejemplos declaran sus funciones antes de usarlas,
  # así que no hace falta generar prototipos.
  { echo '#include <Arduino.h>'; echo "#line 1 \"$name.ino\""; cat "$ino"; } > "$WORK/$name.cpp"
  avr-g++ "${CXXFLAGS[@]}" "${DEFS[@]}" "$WORK/$name.cpp" -o "$WORK/$name.o"
  avr-gcc -w -Os -flto -fuse-linker-plugin -Wl,--gc-sections -mmcu=atmega328p -o "$WORK/$name.elf" "$WORK/$name.o" "$WORK/core.a" -lm
  avr-objcopy -O ihex -R .eeprom "$WORK/$name.elf" "$dir/$name.hex"
  echo "$name: $(avr-size -A "$WORK/$name.elf" | awk '/^\.text/ {print $2}') bytes de flash"
done
