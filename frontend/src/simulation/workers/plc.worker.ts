/// <reference lib="webworker" />
import { exposeEngine } from '../core/engine-host';
import { PlcEngine } from '../engines/plc/plc-engine';

exposeEngine(new PlcEngine(), self as unknown as DedicatedWorkerGlobalScope);
