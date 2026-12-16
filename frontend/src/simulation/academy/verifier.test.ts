import { verifyProject, type Check } from '@elab/academy';
import { TUTORIALS } from '@elab/content';
import { describe, expect, it } from 'vitest';
import type { WorkerLike } from '../core/engine';
import { ExerciseVerifier } from './verifier';

/** Worker simulado en el mismo hilo: responde como academy.worker.ts. */
function inlineWorker(delayMs = 0): WorkerLike & { terminated: boolean } {
  const listeners: ((ev: MessageEvent) => void)[] = [];
  const w = {
    terminated: false,
    postMessage(message: unknown) {
      const { id, project, checks } = message as { id: number; project: Parameters<typeof verifyProject>[0]; checks: Check[] };
      setTimeout(() => {
        if (!w.terminated) for (const l of listeners) l({ data: { id, results: verifyProject(project, checks) } } as MessageEvent);
      }, delayMs);
    },
    addEventListener(type: string, l: (ev: MessageEvent) => void) {
      if (type === 'message') listeners.push(l);
    },
    terminate() {
      w.terminated = true;
    },
  };
  return w as WorkerLike & { terminated: boolean };
}

const tutorial = TUTORIALS[0]!;

describe('corrector de ejercicios', () => {
  it('devuelve los resultados del Worker', async () => {
    const v = new ExerciseVerifier({ factory: () => inlineWorker() });
    const results = await v.verify(tutorial.project, tutorial.checks);
    expect(results.every((r) => r.ok)).toBe(true);
  });

  it('corta una corrección que tarda demasiado y crea otro Worker después', async () => {
    const workers: ReturnType<typeof inlineWorker>[] = [];
    const v = new ExerciseVerifier({ factory: () => workers[workers.push(inlineWorker(workers.length === 0 ? 1000 : 0)) - 1]!, timeoutMs: 20 });
    await expect(v.verify(tutorial.project, tutorial.checks)).rejects.toThrow(/tardó demasiado/);
    expect(workers[0]!.terminated).toBe(true);
    await expect(v.verify(tutorial.project, tutorial.checks)).resolves.toHaveLength(tutorial.checks.length);
  });
});
