import type { EngineDescriptor } from '../../core/engine';

export const NGSPICE_WASM_PATH = 'engines/ngspice/ngspice.wasm';

/**
 * Descriptor del motor ngspice. `supportedTypeIds` empieza vacío: un tipo solo se
 * añade cuando su adaptador netlist->SPICE tiene pruebas (Fase 3).
 */
export const ngspiceDescriptor: EngineDescriptor = {
  id: 'ngspice',
  version: 'ngspice-47',
  capabilities: { analyses: ['op', 'tran', 'ac'], supportedTypeIds: new Set(), realtime: false },
  createWorker: () => new Worker(new URL('../../workers/ngspice.worker.ts', import.meta.url), { type: 'module', name: 'ngspice' }),
};
