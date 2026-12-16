/// <reference lib="webworker" />
import { exposeEngine } from '../core/engine-host';
import { DigitalEngine } from '../engines/digital/digital-engine';

exposeEngine(new DigitalEngine(), self as unknown as DedicatedWorkerGlobalScope);
