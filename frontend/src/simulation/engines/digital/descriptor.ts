import { ALL_COMPONENTS } from '@elab/catalog';
import type { EngineDescriptor } from '../../core/engine';

export const digitalDescriptor: EngineDescriptor = {
  id: 'digital',
  version: 'digital-1',
  capabilities: {
    analyses: ['event'],
    supportedTypeIds: new Set(ALL_COMPONENTS.filter((d) => d.models.digital !== undefined).map((d) => d.typeId)),
    realtime: false,
  },
  createWorker: () => new Worker(new URL('../../workers/digital.worker.ts', import.meta.url), { type: 'module', name: 'digital' }),
};
