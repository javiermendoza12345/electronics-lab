import type { EngineDescriptor } from '../../core/engine';
import { analogTypeIds } from '../analog-types';

export const NGSPICE_WASM_PATH = 'engines/ngspice/ngspice.wasm';

/**
 * Descriptor del motor ngspice. Soporta los tipos del catálogo con elemento analógico;
 * la traducción a SPICE está en @elab/analog y sus pruebas cruzadas en simulation/analog.
 */
export const ngspiceDescriptor: EngineDescriptor = {
  id: 'ngspice',
  version: 'ngspice-47',
  capabilities: { analyses: ['op', 'tran', 'ac'], supportedTypeIds: analogTypeIds('ngspice'), realtime: false },
  createWorker: () => new Worker(new URL('../../workers/ngspice.worker.ts', import.meta.url), { type: 'module', name: 'ngspice' }),
};
