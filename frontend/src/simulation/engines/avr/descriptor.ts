import { ALL_COMPONENTS } from '@elab/catalog';
import type { EngineDescriptor } from '../../core/engine';

export const avrDescriptor: EngineDescriptor = {
  id: 'avr',
  version: 'avr8js-0.21.1',
  capabilities: {
    analyses: ['interactive'],
    supportedTypeIds: new Set(ALL_COMPONENTS.filter((d) => d.models.avr !== undefined || d.models.mna !== undefined).map((d) => d.typeId)),
    realtime: true,
  },
  createWorker: () => new Worker(new URL('../../workers/avr.worker.ts', import.meta.url), { type: 'module', name: 'avr' }),
};
