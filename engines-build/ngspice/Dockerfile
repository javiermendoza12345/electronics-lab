# Build reproducible de ngspice -> WebAssembly para Electronics Lab.
# Uso: ./build.sh  (genera dist/ngspice.mjs + dist/ngspice.wasm)
ARG EMSDK_VERSION=7.0.5
FROM emscripten/emsdk:${EMSDK_VERSION}

ARG NGSPICE_VERSION=47
ARG NGSPICE_SHA256=894e649651f1838a14095e5a5439e7d3aa63e87ede14d283173fda4fcdef675f

# Herramientas de build y usuario sin privilegios para compilar.
RUN apt-get update \
 && apt-get install -y --no-install-recommends autoconf automake bison flex libtool patch \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --create-home --uid 10001 builder \
 && mkdir -p /build && chown builder:builder /build
USER builder
ENV EM_CACHE=/home/builder/.emscripten_cache
WORKDIR /build
COPY ngspice-${NGSPICE_VERSION}.tar.gz /build/ngspice.tar.gz
RUN echo "${NGSPICE_SHA256}  ngspice.tar.gz" | sha256sum -c - \
 && tar -xzf ngspice.tar.gz && mv "ngspice-${NGSPICE_VERSION}" ngspice

COPY patches /build/patches
COPY compile.sh /build/compile.sh
RUN bash /build/compile.sh
