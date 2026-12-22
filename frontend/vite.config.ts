import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { readReleases } from './build/releases.ts';
import { thirdPartyLicenses } from './build/third-party-licenses.ts';

/**
 * Política de seguridad de contenido de producción. Sin 'unsafe-inline' ni
 * 'unsafe-eval': solo se permite compilar WebAssembly ('wasm-unsafe-eval').
 * En desarrollo no se aplica porque Vite inyecta estilos en línea para HMR.
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ');

function contentSecurityPolicy(): Plugin {
  return {
    name: 'elab-csp',
    apply: 'build',
    transformIndexHtml: () => [
      { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CONTENT_SECURITY_POLICY }, injectTo: 'head-prepend' },
    ],
  };
}

/**
 * PWA: el service worker precachea el shell, los Workers y el motor ngspice WASM para
 * que la aplicación abra sin conexión tras la primera visita. Sin CDN ni recursos externos.
 */
const pwa = VitePWA({
  // Una versión nueva espera a que se acepte (ver src/app/pwa.ts).
  registerType: 'prompt',
  injectRegister: false,
  // Los iconos ya entran por globPatterns; así no aparecen dos veces en el precache.
  includeManifestIcons: false,
  manifest: {
    name: 'Electronics Lab',
    short_name: 'Electronics Lab',
    description: 'Laboratorio de electrónica y automatización que funciona en el navegador, sin cuentas ni servidores.',
    lang: 'es',
    start_url: '.',
    scope: '.',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#1d4ed8',
    icons: [
      { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  },
  workbox: {
    globPatterns: ['**/*.{js,mjs,css,html,svg,png,wasm,webmanifest,txt}'],
    // El compilador de Arduino (~5,5 MB) y MicroPython (~0,3 MB) no se descargan con la
    // aplicación: solo al usarlos por primera vez. Desde entonces queda en su propia caché y funciona sin conexión. Las URL
    // llevan la versión (?v=), así una versión nueva no se mezcla con la anterior.
    globIgnores: ['engines/avr-gcc/**', 'engines/micropython/**'],
    runtimeCaching: [
      {
        urlPattern: ({ url }) => /\/engines\/(avr-gcc|micropython)\//.test(url.pathname),
        handler: 'CacheFirst',
        options: { cacheName: 'elab-avr-gcc', expiration: { maxEntries: 24 }, cacheableResponse: { statuses: [200] } },
      },
    ],
    // ngspice.wasm ocupa ~4,5 MB: se precachea entero para que funcione offline.
    maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
    navigateFallback: 'index.html',
    cleanupOutdatedCaches: true,
    // Sin clientsClaim, la pestaña de la primera visita no queda controlada por el service
    // worker hasta recargar: si se pierde la conexión antes, los módulos que se cargan bajo
    // demanda (Academia, editor, PLC) no se pueden abrir.
    clientsClaim: true,
  },
});

/**
 * Ruta base del despliegue. En GitHub Pages la aplicación vive en /electronics-lab/; el
 * workflow de despliegue la pasa con ELAB_BASE. En local y en las pruebas, la raíz.
 */
const base = process.env['ELAB_BASE'] ?? '/';
if (!/^\/([\w.-]+\/)*$/.test(base)) throw new Error(`ELAB_BASE debe empezar y terminar en «/»: ${base}`);

/**
 * `vite build --mode desktop`: la build que empaqueta la versión de escritorio (Tauri). La
 * CSP la pone Tauri (desktop/src-tauri/tauri.conf.json), que además necesita permitir su
 * canal ipc:, y no hay service worker: los archivos ya están en el disco.
 */
export default defineConfig(({ mode }) => ({
  base: mode === 'desktop' ? '/' : base,
  plugins: [react(), tailwindcss(), ...(mode === 'desktop' ? [] : [contentSecurityPolicy()]), thirdPartyLicenses(), pwa],
  define: { __RELEASES__: JSON.stringify(readReleases()) },
  worker: { format: 'es' },
  build: { target: 'es2022', sourcemap: mode !== 'desktop' },
}));
