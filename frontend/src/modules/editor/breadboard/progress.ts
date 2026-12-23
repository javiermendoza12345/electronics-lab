import type { BuildStep } from './steps';

/** Por qué paso va cada montaje: montar un circuito lleva horas y se deja a medias. */
const STORAGE_KEY = 'elab.breadboard';
const KEEP = 30;

type Saved = Readonly<Record<string, { readonly plan: string; readonly step: number }>>;

/** Resumen del plan: si el circuito cambia, los pasos son otros y se empieza de nuevo. */
export function planKey(steps: readonly BuildStep[]): string {
  let h = 5381;
  for (const s of steps) for (const c of `${s.id}|${s.title}|${s.text}`) h = (h * 33 + (c.codePointAt(0) ?? 0)) >>> 0;
  return h.toString(36);
}

export function parseProgress(text: string | null): Saved {
  try {
    const data: unknown = JSON.parse(text ?? '{}');
    if (typeof data !== 'object' || data === null) return {};
    return Object.fromEntries(
      Object.entries(data as Record<string, { plan?: unknown; step?: unknown } | null>).flatMap(([id, v]) => (typeof v?.plan === 'string' && Number.isInteger(v.step) && (v.step as number) >= 0 ? [[id, { plan: v.plan, step: v.step as number }]] : [])),
    );
  } catch {
    return {};
  }
}

const read = (): Saved => {
  try {
    return parseProgress(localStorage.getItem(STORAGE_KEY));
  } catch {
    return {};
  }
};

export function loadStep(projectId: string, plan: string, count: number): number {
  const saved = read()[projectId];
  return saved?.plan === plan ? Math.min(saved.step, count - 1) : 0;
}

export function saveStep(projectId: string, plan: string, step: number): void {
  const rest = Object.entries(read()).filter(([id]) => id !== projectId);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries([...rest.slice(1 - KEEP), [projectId, { plan, step }]])));
  } catch {
    // Sin almacenamiento, el avance dura lo que la ventana.
  }
}
