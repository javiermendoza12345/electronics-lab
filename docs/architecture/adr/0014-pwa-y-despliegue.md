# ADR 0014: PWA sin conexión, actualizaciones y despliegue estático

- Estado: aceptada (Fase 8, 2026-12-16)

## Contexto

El criterio de salida de la Fase 8 es que la aplicación funcione sin conexión tras la primera
carga, en todos sus módulos. Cada módulo arranca su motor en un Worker (ngspice WASM, MNA, AVR,
digital, PLC y Academia), y la Academia, el editor y el PLC se cargan bajo demanda.

## Decisión

- **Precache completo** con `vite-plugin-pwa` (Workbox, `generateSW`): shell, todos los chunks,
  los seis Workers, `ngspice.mjs` y `ngspice.wasm` (~4,5 MB), iconos y licencias. Unos 6,8 MB.
  Los tutoriales y los `.hex` de los ejemplos van dentro de los chunks, así que no hay datos
  aparte que cachear.
- **`clientsClaim`**: sin él, la pestaña de la primera visita no quedaba controlada por el
  service worker hasta recargar, y si la conexión se perdía antes, los módulos cargados bajo
  demanda no abrían. Lo cubre `e2e/offline.spec.ts`, que entra sin red en un enlace profundo.
- **Actualizaciones con aviso** (`registerType: 'prompt'`): una versión nueva espera y se
  muestra un aviso con «Actualizar ahora» y «Más tarde». Recargar sola la página podía cortar
  una simulación en marcha. La recarga la hace `updateApp()` al cambiar el controlador, porque la
  de vite-plugin-pwa no salta cuando la versión nueva la encontró el navegador por su cuenta.
  Las pestañas abiertas comprueban si hay versión nueva cada hora.
- **Carga bajo demanda**: CodeMirror (~530 kB) se descarga al abrir un editor de código
  (`LazyCodeEditor`), no con el editor de circuitos.
- **Despliegue en GitHub Pages** (decisión del usuario, 2026-12-16): el job `pages` de
  `.github/workflows/ci.yml` publica el mismo commit en cuanto pasan `check`, `e2e` y
  `arduino-examples` en un push a `main`. La ruta base se pasa con
  `ELAB_BASE` (la da `actions/configure-pages`). Las rutas internas usan el hash, así que no hace
  falta reescritura de URLs en el servidor.

## Consecuencias

- GitHub Pages no permite fijar cabeceras HTTP: la CSP va en un `<meta>` (ya era así), y no hay
  `frame-ancestors` ni cabeceras de caché propias. Los archivos llevan hash en el nombre, y el
  service worker sirve desde su caché, así que la caché HTTP de Pages (10 min) no afecta.
- Los proyectos siguen solo en IndexedDB del navegador de cada persona: publicar el sitio no
  envía ningún proyecto a ningún servidor.
