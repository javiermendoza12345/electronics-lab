# ngspice nativo

Aquí va el ejecutable de ngspice que se empaqueta con la versión de escritorio. No está en el
repositorio: lo prepara `engines-build/ngspice/native.sh` (compila la fuente oficial en Linux y
macOS; en Windows extrae el ejecutable del paquete oficial).

Sin él, la aplicación de escritorio funciona igual, con el ngspice de WebAssembly y sus límites.
ngspice se distribuye con licencia BSD modificada; ver `THIRD_PARTY_NOTICES.md`.
