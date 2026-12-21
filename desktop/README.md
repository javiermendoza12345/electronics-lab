# Electronics Lab de escritorio

La misma aplicación que la web, dentro de una ventana propia gracias a [Tauri 2](https://tauri.app/):
usa la vista web del sistema (WebView2 en Windows, WebKit en macOS, WebKitGTK en Linux), así
que el instalador ocupa unos 9 MB. Funciona sin conexión desde el primer arranque (los motores
de simulación y el compilador de Arduino van dentro) y añade lo que el navegador no siempre
puede hacer: **subir el programa a un Arduino Uno o Nano real por USB** en cualquier sistema, y simular con
**ngspice nativo**, que admite transitorios de hasta 4 millones de puntos (radio de FM a 98 MHz).

## Descargar los instaladores

El flujo **Escritorio** de GitHub Actions (`.github/workflows/desktop.yml`) construye
`.msi`/`.exe` (Windows), `.dmg` (macOS) y `.deb`/`.AppImage` (Linux). Se lanza a mano en
*Actions → Escritorio → Run workflow*, con cada etiqueta `v*` y en los PR que tocan esta
carpeta; los instaladores quedan como artefactos del run.

Los instaladores no están firmados: Windows SmartScreen y macOS Gatekeeper avisarán la
primera vez («Más información → Ejecutar de todas formas» en Windows; clic derecho → Abrir en macOS).

## Construir en local

Requisitos: Node 22 y pnpm, [Rust estable](https://rustup.rs/) y, en Linux,
`libwebkit2gtk-4.1-dev libudev-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev`.

```bash
pnpm install
engines-build/ngspice/native.sh     # ngspice nativo (opcional; compilador de C, make, bison y flex)
pnpm --filter @elab/desktop dev     # ventana con recarga en caliente (usa el servidor de Vite)
pnpm --filter @elab/desktop build   # instaladores en desktop/src-tauri/target/release/bundle/
```

`build` compila primero el frontend con `vite build --mode desktop`: sin service worker y con
la CSP que fija Tauri en `src-tauri/tauri.conf.json` (la misma que la web más el canal `ipc:`).

## Subir a un Arduino real

1. Conecta el Uno o el Nano por USB.
2. En el editor, análisis **Tiempo real**, pestaña **Programa U1**.
3. En **Placa real por USB** elige el puerto (los que parecen un Arduino salen primero) y pulsa
   **Subir a la placa por USB**. Si el código cambió, se compila antes.

El protocolo (STK500 v1, el del cargador optiboot) está en `frontend/src/hardware/stk500.ts`
y es el mismo para la web (Web Serial en Chrome y Edge) y para el escritorio; el lado Rust
(`src-tauri/src/serial.rs`) solo abre el puerto, lee, escribe y mueve DTR/RTS para reiniciar
la placa. Prueba 115200 baudios (Uno, Nano nuevo) y después 57600 (Nano con el cargador
antiguo), comprueba la firma del ATmega328P, escribe página a página y verifica leyendo.
