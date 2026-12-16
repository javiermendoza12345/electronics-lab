/// <reference lib="webworker" />
import { compileSketch } from '@elab/arduino/compiler';
import { AVR_GCC_PATH, AVR_GCC_TOOLS, type CompilerRequest, type CompilerResponse } from '../engines/avr-gcc/protocol';
import { createToolchain } from '../engines/avr-gcc/loader';

// Los programas (Emscripten) se sirven como recursos estáticos (public/engines/avr-gcc) y el
// service worker los guarda tras la primera descarga; no pasan por el bundler.
const scope = self as unknown as DedicatedWorkerGlobalScope;
const toolchain = createToolchain(new URL(`${import.meta.env.BASE_URL}${AVR_GCC_PATH}`, self.location.origin));
const post = (m: CompilerResponse) => scope.postMessage(m);

async function ready(id: number) {
  post({ id, type: 'stage', stage: 'download' });
  await Promise.all([toolchain.sysroot(), ...AVR_GCC_TOOLS.map((t) => toolchain.host.binary(t))]);
}

// Las compilaciones se atienden de una en una.
let queue: Promise<void> = Promise.resolve();

scope.onmessage = (e: MessageEvent<CompilerRequest>) => {
  const req = e.data;
  queue = queue.then(async () => {
    try {
      await ready(req.id);
      if (req.type === 'prefetch') {
        post({ id: req.id, type: 'ready' });
        return;
      }
      const t0 = performance.now();
      const result = await compileSketch(req.source, toolchain.host, await toolchain.sysroot(), {
        onStage: (stage) => post({ id: req.id, type: 'stage', stage }),
      });
      post({ id: req.id, type: 'result', result, ms: performance.now() - t0 });
    } catch (err) {
      post({ id: req.id, type: 'failure', message: err instanceof Error ? err.message : String(err) });
    }
  });
};
