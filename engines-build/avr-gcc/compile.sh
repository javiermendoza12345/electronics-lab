#!/usr/bin/env bash
# Se ejecuta dentro de la imagen de ./Dockerfile con esta carpeta montada en /w.
# Compila a WebAssembly cc1plus (avr-gcc 7.3.0), as, ld y objcopy (binutils 2.26 de Atmel).
# Uso: compile.sh [unpack|native|deps|binutils|gcc|all]
set -euo pipefail
W=/w; S=$W/src; B=$W/work; D=$B/deps; N=$B/native; OUT=$W/out
J=${JOBS:-$(nproc)}
export EM_CACHE=$B/emcache SOURCE_DATE_EPOCH=0
GCCV=gcc-avr-7.3.0+Atmel3.7.0
BINV=binutils-avr-2.26.20160125+Atmel3.7.0
# wasm32 es ILP32 como i686; build != host hace que configure no intente ejecutar pruebas.
HOST=i686-pc-linux-gnu
BUILD=x86_64-pc-linux-gnu
# La libc de Emscripten ya trae psignal/strsignal: las copias de libiberty chocan con ella.
export ac_cv_func_psignal=yes ac_cv_func_strsignal=yes
# Módulos ES con una función fábrica: el navegador crea una instancia nueva por paso
# (GCC guarda estado global entre ejecuciones). Archivos en MEMFS.
WEBLD="-O2 -sALLOW_MEMORY_GROWTH=1 -sEXIT_RUNTIME=1 -sSTACK_SIZE=8MB -sMODULARIZE=1 -sEXPORT_ES6=1 \
 -sEXPORT_NAME=createTool -sENVIRONMENT=web,worker,node -sINVOKE_RUN=0 -sFORCE_FILESYSTEM=1 \
 -sEXPORTED_RUNTIME_METHODS=FS,callMain"
mkdir -p "$B" "$D" "$OUT"

apply_series() { # dir, debian/patches
  local dir=$1 patches=$2
  grep -v '^#' "$patches/series" | while read -r p; do
    [[ -n "$p" ]] || continue
    (cd "$dir" && patch -p1 --forward -s < "$patches/$p")
  done
}

unpack() {
  cd "$B"; rm -rf "$GCCV" "$BINV" gcc-deb bin-deb gmp mpfr mpc
  tar xf "$S/gcc-avr_7.3.0+Atmel3.7.0.orig.tar.xz"
  mkdir gcc-deb && tar -C gcc-deb -xf "$S/gcc-avr_7.3.0+Atmel3.7.0-1.debian.tar.xz"
  apply_series "$GCCV" "$B/gcc-deb/debian/patches"
  tar xf "$S/binutils-avr_2.26.20160125+Atmel3.7.0.orig.tar.xz" && mv binutils-avr_2.26.20160125+Atmel3.7.0 "$BINV"
  mkdir bin-deb && tar -C bin-deb -xf "$S/binutils-avr_2.26.20160125+Atmel3.7.0-2.debian.tar.xz"
  apply_series "$BINV" "$B/bin-deb/debian/patches"
  tar xf "$S/gmp_6.3.0+dfsg.orig.tar.xz" && mv gmp-6.3.0+dfsg gmp
  # El tarball «dfsg» de Debian no trae la documentación: un Makefile vacío en su lugar.
  mkdir -p gmp/doc && printf 'all install:\n%%:\n\t@:\n' > gmp/doc/Makefile.in
  tar xf "$S/mpfr4_4.2.1.orig.tar.xz" && mv mpfr-4.2.1 mpfr
  tar xf "$S/mpclib3_1.3.1.orig.tar.gz" && mv mpc-1.3.1 mpc
}

# binutils nativo para AVR: el configure de GCC lo usa para sondear el ensamblador.
native() {
  rm -rf "$B/native-b" && mkdir "$B/native-b" && cd "$B/native-b"
  CFLAGS="-w -O2" "../$BINV/binutils/configure" --target=avr --prefix="$N" --disable-nls --disable-werror \
    --disable-gdb --disable-sim --disable-readline --disable-libdecnumber > configure.log
  make -j"$J" all-gas all-ld all-binutils > make.log
  make install-gas install-ld install-binutils > install.log
}

deps() { # GMP, MPFR, MPC para el host WebAssembly (C genérico, sin ensamblador)
  rm -rf "$B/gmp-b" "$B/mpfr-b" "$B/mpc-b" "$D"; mkdir -p "$D"
  mkdir "$B/gmp-b" && cd "$B/gmp-b"
  emconfigure ../gmp/configure --host=none --build=$BUILD --disable-assembly --disable-shared --enable-static \
    --prefix="$D" CC_FOR_BUILD=gcc > configure.log
  emmake make -j"$J" > make.log && emmake make install > install.log
  mkdir "$B/mpfr-b" && cd "$B/mpfr-b"
  emconfigure ../mpfr/configure --host=$HOST --build=$BUILD --disable-shared --enable-static \
    --with-gmp="$D" --prefix="$D" > configure.log
  emmake make -j"$J" > make.log && emmake make install > install.log
  mkdir "$B/mpc-b" && cd "$B/mpc-b"
  emconfigure ../mpc/configure --host=$HOST --build=$BUILD --disable-shared --enable-static \
    --with-gmp="$D" --with-mpfr="$D" --prefix="$D" > configure.log
  emmake make -j"$J" > make.log && emmake make install > install.log
}

binutils() {
  rm -rf "$B/binutils-b" && mkdir "$B/binutils-b" && cd "$B/binutils-b"
  # binutils llama a funciones a través de punteros de otro tipo: en nativo funciona, en wasm
  # es una trampa. EMULATE_FUNCTION_POINTER_CASTS lo tolera.
  CFLAGS="-w -O2" LDFLAGS="$WEBLD -sEMULATE_FUNCTION_POINTER_CASTS=1" CC_FOR_BUILD=gcc \
  emconfigure "../$BINV/binutils/configure" --host=$HOST --build=$BUILD --target=avr --prefix=/sysroot \
    --disable-nls --disable-werror --disable-gdb --disable-sim --disable-readline --disable-libdecnumber \
    --disable-plugins --disable-shared > configure.log
  emmake make -j"$J" all-gas all-ld all-binutils > make.log
  cp gas/as-new "$OUT/as.mjs"; cp gas/as-new.wasm "$OUT/as.wasm"
  cp ld/ld-new "$OUT/ld.mjs"; cp ld/ld-new.wasm "$OUT/ld.wasm"
  cp binutils/objcopy "$OUT/objcopy.mjs"; cp binutils/objcopy.wasm "$OUT/objcopy.wasm"
}

gcc_() { # solo cc1plus: el navegador ejecuta el compilador, as y ld por su cuenta (sin el driver gcc)
  export PATH="$PATH:$N/bin"
  rm -rf "$B/gcc-b" && mkdir "$B/gcc-b" && cd "$B/gcc-b"
  CFLAGS="-w -O2" CXXFLAGS="-w -O2 -std=gnu++98" LDFLAGS="$WEBLD" CC_FOR_BUILD=gcc CXX_FOR_BUILD=g++ \
  CFLAGS_FOR_BUILD="-O2" CXXFLAGS_FOR_BUILD="-O2 -std=gnu++98" \
  emconfigure "../$GCCV/gcc/configure" --host=$HOST --build=$BUILD --target=avr --prefix=/sysroot \
    --enable-languages=c,c++ --disable-nls --disable-libssp --disable-libcc1 --disable-shared \
    --enable-long-long --with-avrlibc=yes --disable-plugin --disable-lto --without-isl --disable-bootstrap \
    --with-gmp="$D" --with-mpfr="$D" --with-mpc="$D" \
    --with-as="$N/bin/avr-as" --with-ld="$N/bin/avr-ld" > configure.log
  # all-gcc enlaza también gcov-tool, que necesita ftw (no existe en Emscripten): -k y se
  # comprueba después que cc1plus existe. Hay que pasar por el nivel superior: es el que da el
  # compilador nativo a los programas generadores de GCC.
  emmake make -k -j"$J" all-gcc > make.log 2>&1 || true
  [[ -f gcc/cc1plus.wasm ]] || { tail -60 make.log; exit 1; }
  cp gcc/cc1plus "$OUT/cc1plus.mjs"; cp gcc/cc1plus.wasm "$OUT/cc1plus.wasm"
}

case "${1:-all}" in
  unpack) unpack ;; native) native ;; deps) deps ;; binutils) binutils ;; gcc) gcc_ ;;
  all) unpack; native; deps; binutils; gcc_ ;;
  *) echo "Paso desconocido: $1" >&2; exit 1 ;;
esac
