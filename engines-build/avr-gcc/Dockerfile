# Imagen de build de la cadena avr-gcc -> WebAssembly. Ver build.sh.
ARG EMSDK_VERSION=4.0.10
FROM emscripten/emsdk:${EMSDK_VERSION}
# m4 (GMP), bison y flex (binutils), texinfo (los configure de GNU lo buscan).
RUN apt-get update \
 && apt-get install -y --no-install-recommends m4 bison flex texinfo \
 && rm -rf /var/lib/apt/lists/*
