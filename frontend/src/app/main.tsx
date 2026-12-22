import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/index.css';
import { App } from './App';
import { startBackups } from './backup';
import { startDesktopUpdates } from './desktop-update';
import { registerServiceWorker } from './pwa';
import { initLang } from './i18n';
import { initTheme } from './theme';
import { myParts } from '../storage';
import { registerParts } from './user-parts';

initTheme();
initLang();
// «Mi biblioteca» de piezas propias: disponible en cuanto se lee del navegador.
void myParts
  .list()
  .then((parts) => registerParts(parts, { replace: true }))
  .catch(() => undefined);

const root = document.getElementById('root');
if (!root) throw new Error('No se encontró el elemento #root');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
registerServiceWorker();
startDesktopUpdates();
startBackups();
