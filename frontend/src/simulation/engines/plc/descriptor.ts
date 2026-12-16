import type { EngineDescriptor } from '../../core/engine';

export const plcDescriptor: EngineDescriptor = {
  id: 'plc',
  version: 'elab-plc-1',
  capabilities: { analyses: ['interactive'], supportedTypeIds: new Set(), realtime: true },
  createWorker: () => new Worker(new URL('../../workers/plc.worker.ts', import.meta.url), { type: 'module', name: 'plc' }),
};
