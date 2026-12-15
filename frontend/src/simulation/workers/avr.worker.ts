/// <reference lib="webworker" />
import { exposeEngine } from '../core/engine-host';
import { AvrEngine } from '../engines/avr/avr-engine';

exposeEngine(new AvrEngine(), self as unknown as DedicatedWorkerGlobalScope);
