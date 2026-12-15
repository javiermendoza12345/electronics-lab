# Build reproducible de ngspice -> WebAssembly para Electronics Lab.
# Uso: ./build.sh  (genera dist/ngspice.mjs + dist/ngspice.wasm)
ARG EMSDK_VERSION=7.0.5
FROM emscripten/emsdk:${EMSDK_VERSION}

ARG NGSPICE_VERSION=47
ARG NGSPICE_SHA256=894e649651f1838a14095e5a5439e7d3aa63e87ede14d283173fda4fcdef675f

RUN apt-get update \
 && apt-get install -y --no-install-recommends bison flex autoconf automake libtool patch \
 && rm -rf /var/lib/apt/lists/*

# Compilar sin privilegios: usuario dedicado y caché de Emscripten propia.
RUN useradd --create-home --uid 10001 builder \
 && mkdir -p /build && chown builder:builder /build
USER builder
ENV EM_CACHE=/home/builder/.emscripten_cache
WORKDIR /build
COPY --chown=builder:builder ngspice-${NGSPICE_VERSION}.tar.gz /build/ngspice.tar.gz
RUN echo "${NGSPICE_SHA256}  ngspice.tar.gz" | sha256sum -c - \
 && tar -xzf ngspice.tar.gz && mv ngspice-${NGSPICE_VERSION} ngspice

COPY --chown=builder:builder patches /build/patches
COPY --chown=builder:builder compile.sh /build/compile.sh
RUN bash /build/compile.sh
