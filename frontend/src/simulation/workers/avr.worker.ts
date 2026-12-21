/// <reference lib="webworker" />
import { exposeEngine } from '../core/engine-host';
import { AvrEngine } from '../engines/avr/avr-engine';
import { createMicroPythonLoader } from '../engines/micropython/loader';
import { MICROPYTHON_PATH } from '../engines/micropython/protocol';

// El intérprete de MicroPython solo se descarga si el circuito tiene una Pico o un ESP32.
const micropython = createMicroPythonLoader(new URL(`${import.meta.env.BASE_URL}${MICROPYTHON_PATH}`, self.location.origin));

exposeEngine(new AvrEngine({ micropython }), self as unknown as DedicatedWorkerGlobalScope);
