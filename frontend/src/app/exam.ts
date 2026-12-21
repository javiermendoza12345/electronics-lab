import { useEffect, useState, useSyncExternalStore } from 'react';

/**
 * Exámenes con tiempo límite en este navegador. No hay servidor: el reloj es el del equipo
 * del alumno, y la hora de inicio se guarda para que recargar o cerrar la pestaña no lo pare.
 * La entrega (ver modules/teacher/task.ts) lleva las horas, para que el profesor las juzgue.
 */
export interface ExamRecord {
  /** Clave de la tarea (`tarea:<huella>`). */
  readonly key: string;
  readonly title: string;
  /** Ruta de la página del examen. */
  readonly href: string;
  readonly startedAt: number;
  readonly endsAt: number;
  /** Se permiten el tutor y la comprobación automática. */
  readonly help: boolean;
  readonly finished?: { readonly at: number; readonly reason: ExamEnd };
}

export type ExamEnd = 'submitted' | 'timeout';

export const MIN_EXAM_MINUTES = 1;
export const MAX_EXAM_MINUTES = 300;

const STORAGE_KEY = 'elab.exams';

/** Lee los exámenes guardados; lo que no tenga la forma esperada se descarta. */
export function parseExams(text: string | null): ExamRecord[] {
  if (!text) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  return raw.filter((r: unknown): r is ExamRecord => {
    if (typeof r !== 'object' || r === null) return false;
    const e = r as Partial<ExamRecord>;
    return typeof e.key === 'string' && typeof e.title === 'string' && typeof e.href === 'string' && e.href.startsWith('#/tarea/') && Number.isFinite(e.startedAt) && Number.isFinite(e.endsAt) && typeof e.help === 'boolean';
  });
}

export const isRunning = (e: ExamRecord, now: number): boolean => e.finished === undefined && now < e.endsAt;
/** Se acabó el tiempo, pero todavía no se ha cerrado (la aplicación pudo estar cerrada). */
export const isExpired = (e: ExamRecord, now: number): boolean => e.finished === undefined && now >= e.endsAt;

/** Tiempo que queda como «mm:ss» (o «h:mm:ss»), redondeado hacia arriba. */
export function formatCountdown(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const two = (n: number): string => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  const rest = `${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}`;
  return h > 0 ? `${h}:${rest}` : rest;
}

const listeners = new Set<() => void>();

function read(): ExamRecord[] {
  try {
    return parseExams(localStorage.getItem(STORAGE_KEY));
  } catch {
    return [];
  }
}

let exams: readonly ExamRecord[] = typeof window === 'undefined' ? [] : read();

const notify = (): void => {
  for (const l of listeners) l();
};

if (typeof window !== 'undefined') {
  // Otra pestaña del navegador empezó o terminó un examen.
  window.addEventListener('storage', (e) => {
    if (e.key !== STORAGE_KEY) return;
    exams = read();
    notify();
  });
}

function write(next: readonly ExamRecord[]): void {
  exams = next;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  notify();
}

/** Empieza un examen; si ya se había empezado, devuelve el que hay: el reloj no se reinicia. */
export function startExam(exam: { readonly key: string; readonly title: string; readonly href: string; readonly minutes: number; readonly help: boolean }, now: number = Date.now()): ExamRecord {
  const known = exams.find((e) => e.key === exam.key);
  if (known) return known;
  const record: ExamRecord = { key: exam.key, title: exam.title, href: exam.href, startedAt: now, endsAt: now + exam.minutes * 60_000, help: exam.help };
  write([...exams, record]);
  return record;
}

/** Cierra un examen. El primer cierre manda: una entrega no se convierte luego en «fuera de tiempo». */
export function finishExam(key: string, reason: ExamEnd, now: number = Date.now()): void {
  if (!exams.some((e) => e.key === key && !e.finished)) return;
  write(exams.map((e) => (e.key === key ? { ...e, finished: { at: reason === 'timeout' ? e.endsAt : now, reason } } : e)));
}

const subscribe = (l: () => void): (() => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const useExams = (): readonly ExamRecord[] => useSyncExternalStore(subscribe, () => exams);

/** La hora actual, refrescada cada medio segundo mientras `active`. */
export function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const tick = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(tick);
  }, [active]);
  return now;
}

/** Examen en marcha en este navegador, si lo hay. */
export function useRunningExam(): ExamRecord | undefined {
  const all = useExams();
  const now = useNow(all.some((e) => !e.finished));
  return all.find((e) => isRunning(e, now));
}

/** Examen en marcha sin ayudas: ni el tutor ni otra persona pueden echar una mano, en ningún proyecto. */
export function useHelpLocked(): boolean {
  const exam = useRunningExam();
  return exam !== undefined && !exam.help;
}
