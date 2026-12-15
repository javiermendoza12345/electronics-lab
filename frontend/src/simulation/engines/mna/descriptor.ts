import type { EngineDescriptor } from '../../core/engine';
import { analogTypeIds } from '../analog-types';

export const mnaDescriptor: EngineDescriptor = {
  id: 'mna',
  version: 'mna-1',
  capabilities: { analyses: ['op', 'tran'], supportedTypeIds: analogTypeIds('mna'), realtime: true },
  createWorker: () => new Worker(new URL('../../workers/mna.worker.ts', import.meta.url), { type: 'module', name: 'mna' }),
};
