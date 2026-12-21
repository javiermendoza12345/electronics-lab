import type { Check, CheckResult } from '@elab/academy';
import type { Project } from '@elab/schema';
import { lang, t } from '../../app/i18n';
import type { WorkerLike } from '../core/engine';

/** Tiempo máximo de una corrección: los guiones más largos simulan unos segundos. */
export const VERIFY_TIMEOUT_MS = 60_000;

type Factory = () => WorkerLike;

const defaultFactory: Factory = () => new Worker(new URL('../workers/academy.worker.ts', import.meta.url), { type: 'module', name: 'academia' });

interface Pending {
  readonly resolve: (r: CheckResult[]) => void;
  readonly reject: (e: Error) => void;
  readonly timer: ReturnType<typeof setTimeout>;
}

/** Ejecuta las comprobaciones de los ejercicios en un Worker y lo recrea si se pasa de tiempo. */
export class ExerciseVerifier {
  readonly #factory: Factory;
  readonly #timeoutMs: number;
  readonly #pending = new Map<number, Pending>();
  #worker: WorkerLike | null = null;
  #next = 1;

  constructor(options: { factory?: Factory; timeoutMs?: number } = {}) {
    this.#factory = options.factory ?? defaultFactory;
    this.#timeoutMs = options.timeoutMs ?? VERIFY_TIMEOUT_MS;
  }

  verify(project: Project, checks: readonly Check[]): Promise<CheckResult[]> {
    const worker = this.#ensure();
    const id = this.#next++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.#fail(new Error(t('La corrección tardó demasiado y se ha detenido.'))), this.#timeoutMs);
      this.#pending.set(id, { resolve, reject, timer });
      worker.postMessage({ id, project, checks, lang });
    });
  }

  dispose(): void {
    this.#fail(new Error(t('Corrección cancelada.')));
  }

  #ensure(): WorkerLike {
    if (this.#worker) return this.#worker;
    const worker = this.#factory();
    worker.addEventListener('message', (event: MessageEvent) => {
      const data = event.data as { id: number; results?: CheckResult[]; error?: string };
      const p = this.#pending.get(data.id);
      if (!p) return;
      clearTimeout(p.timer);
      this.#pending.delete(data.id);
      if (data.results) p.resolve(data.results);
      else p.reject(new Error(data.error ?? t('Error inesperado al corregir.')));
    });
    worker.addEventListener('error', (event: ErrorEvent) => this.#fail(new Error(event.message || t('El corrector se detuvo por un error.'))));
    this.#worker = worker;
    return worker;
  }

  /** Termina el Worker y rechaza todo lo pendiente; la siguiente corrección crea otro. */
  #fail(error: Error): void {
    this.#worker?.terminate();
    this.#worker = null;
    for (const p of this.#pending.values()) {
      clearTimeout(p.timer);
      p.reject(error);
    }
    this.#pending.clear();
  }
}
