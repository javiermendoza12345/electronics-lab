/// <reference lib="webworker" />
import { exposeEngine } from '../core/engine-host';
import { NgspiceEngine } from '../engines/ngspice/ngspice-engine';
import type { NgspiceFactory } from '../engines/ngspice/ngspice-module';

// El módulo Emscripten se sirve como recurso estático versionado (public/engines/ngspice)
// y se cachea por la PWA; no pasa por el bundler.
const base = new URL(`${import.meta.env.BASE_URL}engines/ngspice/`, self.location.origin);

const factory: NgspiceFactory = async (options) => {
  const mod = (await import(/* @vite-ignore */ new URL('ngspice.mjs', base).href)) as { default: NgspiceFactory };
  return mod.default(options);
};

exposeEngine(new NgspiceEngine(factory), self as unknown as DedicatedWorkerGlobalScope);
