# Electronics Lab de escritorio

La misma aplicación que la web, dentro de una ventana propia gracias a [Tauri 2](https://tauri.app/):
usa la vista web del sistema (WebView2 en Windows, WebKit en macOS, WebKitGTK en Linux), así
que el instalador ocupa unos 9 MB. Funciona sin conexión desde el primer arranque (los motores
de simulación y el compilador de Arduino van dentro) y añade lo que el navegador no siempre
puede hacer: **subir el programa a un Arduino Uno o Nano real por USB** en cualquier sistema, y simular con
**ngspice nativo**, que admite transitorios de hasta 4 millones de puntos (radio de FM a 98 MHz).

## Descargar los instaladores

En la [última Release](https://github.com/javiermendoza12345/electronics-lab/releases/latest):
`.exe` o `.msi` (Windows), `.AppImage` o `.deb` (Linux) y `.dmg` (macOS con Apple Silicon, que a
veces llega un poco más tarde que los demás).

Los instaladores no llevan certificado de Microsoft ni de Apple: Windows SmartScreen y macOS Gatekeeper avisarán la
primera vez («Más información → Ejecutar de todas formas» en Windows; clic derecho → Abrir en macOS).

## Actualizaciones

La aplicación busca una versión nueva al abrir y cada 6 horas, avisa con la lista de novedades y,
si la persona acepta, la descarga, guarda los proyectos abiertos, la instala y se reinicia. También
se puede buscar a mano: panel de proyectos → **Versión x.y.z** → **Buscar actualizaciones**. Es la
única conexión que hace por su cuenta: pide `latest.json` a las Releases de GitHub, sin enviar datos.

Cada instalador va firmado con la clave privada del proyecto y la aplicación rechaza el que no lo
esté o el que se firmó para otra versión (`src-tauri/src/update.rs`). La 0.1.0 no se actualiza sola:
hay que instalar la 0.2.0 a mano. Las compiladas en local tampoco.

### Publicar una versión

1. Añade las novedades (en español e inglés) en un archivo propio, `frontend/src/app/releases/<tema>.json`.
   El número de versión sale solo del orden de fusión: ver el
   [README de esa carpeta](../frontend/src/app/releases/README.md).
2. Al llegar a `main`, el flujo **Escritorio** construye y firma los tres sistemas. La Release
   `vX.Y.Z` sale con Windows y Linux en cuanto terminan los dos, y macOS se añade después. Si
   GitHub no tiene un macOS libre, ese trabajo falla sin afectar a los demás: en el run, **Re-run
   failed jobs**. Hasta entonces, en macOS la aplicación no ofrece la versión nueva.

En los PR el flujo hace lo mismo con una clave de usar y tirar y sin publicar. macOS solo se
construye si el PR cambia la parte nativa (`desktop/src-tauri`, `engines-build/ngspice`,
`scripts/desktop-*` o el propio flujo); al publicar desde `main` se construye siempre. La
comprobación `escritorio` resume el resultado de Windows y Linux, y pasa al momento si el PR no
toca nada de escritorio.

### Clave de firma (una sola vez)

1. Crea la pareja de claves en tu equipo, con contraseña:
   `npx @tauri-apps/cli@2 signer generate -w electronics-lab.key`
2. En GitHub, **Settings → Secrets and variables → Actions**:
   - pestaña *Secrets*: `TAURI_SIGNING_PRIVATE_KEY` (contenido de `electronics-lab.key`) y
     `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (la contraseña);
   - pestaña *Variables*: `TAURI_UPDATER_PUBKEY` (contenido de `electronics-lab.key.pub`).
3. **Actions → Escritorio → Run workflow** en `main` publica la versión que esté pendiente.

Guarda una copia de `electronics-lab.key` y su contraseña fuera del repositorio. Si se pierden,
las aplicaciones ya instaladas no aceptarán más actualizaciones y habrá que reinstalarlas a mano.

## Copias de seguridad

La carpeta de las copias automáticas la elige la persona en el diálogo del sistema y la recuerda el
lado Rust (`src-tauri/src/backup.rs`, archivo `carpeta-de-copias.txt` en la configuración de la
aplicación). La interfaz solo manda nombres de copia, nunca rutas. Formato y reglas: ADR 0016.

## Construir en local

Requisitos: Node 22 y pnpm, [Rust estable](https://rustup.rs/) y, en Linux,
`libwebkit2gtk-4.1-dev libudev-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev`.

```bash
pnpm install
engines-build/ngspice/native.sh     # ngspice nativo (opcional; compilador de C, make, bison y flex)
pnpm --filter @elab/desktop dev     # ventana con recarga en caliente (usa el servidor de Vite)
pnpm --filter @elab/desktop build   # instaladores (con versión 0.0.0) en desktop/src-tauri/target/release/bundle/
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
