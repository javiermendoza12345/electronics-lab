/// <reference lib="webworker" />
import { exposeEngine } from '../core/engine-host';
import { MnaEngine } from '../engines/mna/mna-engine';

exposeEngine(new MnaEngine(), self as unknown as DedicatedWorkerGlobalScope);
