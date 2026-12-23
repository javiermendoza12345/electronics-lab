/**
 * Modo profesor sin servidor: una tarea (enunciado, proyecto de partida y comprobaciones)
 * viaja comprimida en el fragmento de un enlace (`#/tarea/…`), igual que un proyecto
 * compartido. El alumno la resuelve en su navegador y devuelve otro enlace (`#/entrega/…`)
 * con su proyecto; al abrirlo, el profesor vuelve a corregirlo con los mismos motores, así
 * que la nota no depende de lo que diga el enlace.
 */
import { t } from '../../app/i18n';
import type { ArduinoStep, Check, PlcStep, Range } from '@elab/academy';
import { createProjectFile, importProjectFile, type ImportOptions, type Project } from '@elab/schema';
import { decodeShare, encodeShare, withoutBoard } from '../../app/share';
import { MAX_EXAM_MINUTES, MIN_EXAM_MINUTES, type ExamEnd } from '../../app/exam';
import { APP_INFO } from '../../storage/projects';

const TASK_FORMAT = 'electronics-lab/tarea';
const SUBMISSION_FORMAT = 'electronics-lab/entrega';

export const MAX_CHECKS = 30;
const MAX_STEPS = 200;
const MAX_TEXT = 4000;

export interface Task {
  readonly title: string;
  readonly instructions: string;
  /** Nombre del profesor (opcional). */
  readonly author: string;
  readonly project: Project;
  readonly checks: readonly Check[];
  /** Presente si la tarea es un examen con tiempo límite. */
  readonly exam?: ExamRules;
}

export interface ExamRules {
  readonly minutes: number;
  /** Deja usar el tutor y la comprobación automática durante el examen. */
  readonly help: boolean;
}

export interface Submission {
  readonly task: Task;
  readonly student: string;
  readonly project: Project;
  readonly submittedAt: string;
  /** Cuándo empezó el examen y por qué terminó, según el reloj del alumno. */
  readonly exam?: { readonly startedAt: string; readonly reason: ExamEnd };
}

/** Margen (ms) antes de dar una entrega por tardía: lo que tarda en cerrarse sola. */
const EXAM_GRACE_MS = 5000;

export interface ExamTiming {
  readonly usedMs: number;
  readonly limitMs: number;
  /** Entregó o modificó el proyecto después del límite, o las horas no cuadran. */
  readonly suspicious: boolean;
}

/** Tiempo empleado en un examen; null si la entrega no es de un examen. */
export function examTiming(sub: Submission): ExamTiming | null {
  const rules = sub.task.exam;
  if (!rules) return null;
  const limitMs = rules.minutes * 60_000;
  // Una entrega de examen sin hora de inicio no salió de la página del examen.
  if (!sub.exam) return { usedMs: 0, limitMs, suspicious: true };
  const start = Date.parse(sub.exam.startedAt);
  const usedMs = Date.parse(sub.submittedAt) - start;
  const lastEditMs = Date.parse(sub.project.updatedAt) - start;
  return { usedMs, limitMs, suspicious: usedMs < 0 || usedMs > limitMs + EXAM_GRACE_MS || lastEditMs > limitMs + EXAM_GRACE_MS };
}

export type Decoded<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly message: string };

// ───────────────────────── Codificar ─────────────────────────

async function taskDoc(task: Task, now: Date): Promise<Record<string, unknown>> {
  return {
    title: task.title.slice(0, 200),
    instructions: task.instructions.slice(0, MAX_TEXT),
    author: task.author.slice(0, 100),
    checks: task.checks,
    ...(task.exam ? { exam: { minutes: task.exam.minutes, help: task.exam.help } } : {}),
    project: await createProjectFile(withoutBoard(task.project), APP_INFO, now),
  };
}

export async function encodeTask(task: Task, now: Date = new Date()): Promise<string> {
  return encodeShare(JSON.stringify({ format: TASK_FORMAT, version: 1, ...(await taskDoc(task, now)) }));
}

export async function encodeSubmission(sub: Submission, now: Date = new Date()): Promise<string> {
  return encodeShare(
    JSON.stringify({
      format: SUBMISSION_FORMAT,
      version: 1,
      student: sub.student.slice(0, 100),
      submittedAt: sub.submittedAt,
      ...(sub.exam ? { exam: sub.exam } : {}),
      task: await taskDoc(sub.task, now),
      project: await createProjectFile(withoutBoard(sub.project), APP_INFO, now),
    }),
  );
}

// ───────────────────────── Decodificar ─────────────────────────

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, max = MAX_TEXT): string | null => (typeof v === 'string' && v.length <= max ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function range(v: unknown): Range | null {
  if (!isObject(v)) return null;
  const min = num(v['min']);
  const max = num(v['max']);
  return min !== null && max !== null && min <= max ? { min, max } : null;
}

function arduinoStep(s: unknown): ArduinoStep | null {
  if (!isObject(s)) return null;
  const keys = Object.keys(s);
  const one = (k: string) => keys.length === 1 && k in s;
  const two = (a: string, b: string) => keys.length === 2 && a in s && b in s;
  const three = (a: string, b: string, c: string) => keys.length === 3 && a in s && b in s && c in s;
  const id = (k: string) => str(s[k], 64);
  if (one('run')) {
    const run = num(s['run']);
    return run !== null && run > 0 && run <= 30 ? { run } : null;
  }
  if (two('press', 'closed') && id('press') && typeof s['closed'] === 'boolean') return { press: id('press') ?? '', closed: s['closed'] };
  if (two('pot', 'position') && id('pot') && num(s['position']) !== null) return { pot: id('pot') ?? '', position: num(s['position']) ?? 0 };
  if (two('sensor', 'value') && id('sensor') && num(s['value']) !== null) return { sensor: id('sensor') ?? '', value: num(s['value']) ?? 0 };
  if (one('serialIn') && str(s['serialIn'], 500) !== null) return { serialIn: str(s['serialIn'], 500) ?? '' };
  if (two('expectPin', 'level') && id('expectPin') && (s['level'] === 'high' || s['level'] === 'low')) return { expectPin: id('expectPin') ?? '', level: s['level'] };
  if (two('expectLed', 'lit') && id('expectLed') && typeof s['lit'] === 'boolean') return { expectLed: id('expectLed') ?? '', lit: s['lit'] };
  if (three('expectBlink', 'window', 'range') && id('expectBlink') && range(s['range'])) {
    const window = num(s['window']);
    return window !== null && window > 0 && window <= 10 ? { expectBlink: id('expectBlink') ?? '', window, range: range(s['range']) ?? { min: 0, max: 0 } } : null;
  }
  if (two('expectReading', 'range') && id('expectReading') && range(s['range'])) return { expectReading: id('expectReading') ?? '', range: range(s['range']) ?? { min: 0, max: 0 } };
  if (two('expectActuator', 'range') && id('expectActuator') && range(s['range'])) return { expectActuator: id('expectActuator') ?? '', range: range(s['range']) ?? { min: 0, max: 0 } };
  if (one('expectSerial') && str(s['expectSerial'], 500) !== null) return { expectSerial: str(s['expectSerial'], 500) ?? '' };
  if (one('expectSerialValue') && range(s['expectSerialValue'])) return { expectSerialValue: range(s['expectSerialValue']) ?? { min: 0, max: 0 } };
  return null;
}

function plcStep(s: unknown): PlcStep | null {
  if (!isObject(s)) return null;
  const keys = Object.keys(s);
  const bit = (v: unknown) => {
    const n = num(v);
    return n !== null && Number.isInteger(n) && n >= 0 && n < 64 ? n : null;
  };
  if (keys.length === 1 && 'run' in s) {
    const run = num(s['run']);
    return run !== null && run > 0 && run <= 180_000 ? { run } : null;
  }
  if (keys.length === 2 && 'operate' in s && bit(s['operate']) !== null && typeof s['on'] === 'boolean') return { operate: bit(s['operate']) ?? 0, on: s['on'] };
  if (keys.length === 2 && 'expectOutput' in s && bit(s['expectOutput']) !== null && typeof s['on'] === 'boolean') return { expectOutput: bit(s['expectOutput']) ?? 0, on: s['on'] };
  if (keys.length === 2 && 'expectState' in s && str(s['expectState'], 64) && range(s['range'])) return { expectState: str(s['expectState'], 64) ?? '', range: range(s['range']) ?? { min: 0, max: 0 } };
  return null;
}

function steps<T>(v: unknown, parse: (s: unknown) => T | null): T[] | null {
  if (!Array.isArray(v) || v.length === 0 || v.length > MAX_STEPS) return null;
  const out: T[] = [];
  for (const s of v) {
    const p = parse(s);
    if (p === null) return null;
    out.push(p);
  }
  return out;
}

/** Valida una comprobación que llega de un enlace (datos de terceros). */
export function parseCheck(v: unknown): Check | null {
  if (!isObject(v)) return null;
  const label = str(v['label'], 300);
  if (!label) return null;
  const component = str(v['component'], 64);
  const at = v['at'] === undefined ? undefined : num(v['at']);
  switch (v['kind']) {
    case 'reading': {
      const r = range(v['range']);
      if (!component || !r || at === null || (at !== undefined && at < 0)) return null;
      return { kind: 'reading', label, component, range: r, ...(at === undefined ? {} : { at }) };
    }
    case 'actuator': {
      const r = range(v['range']);
      return component && r ? { kind: 'actuator', label, component, range: r } : null;
    }
    case 'led':
      return component && typeof v['lit'] === 'boolean' ? { kind: 'led', label, component, lit: v['lit'] } : null;
    case 'logic':
      return component && typeof at === 'number' && at >= 0 && (v['value'] === 0 || v['value'] === 1) ? { kind: 'logic', label, component, at, value: v['value'] } : null;
    case 'hex': {
      const value = num(v['value']);
      return component && typeof at === 'number' && at >= 0 && value !== null && Number.isInteger(value) ? { kind: 'hex', label, component, at, value } : null;
    }
    case 'truth-table': {
      const column = str(v['column'], 1024);
      return component && column && /^[01XZ]+$/.test(column) ? { kind: 'truth-table', label, component, column } : null;
    }
    case 'arduino': {
      const s = steps(v['steps'], arduinoStep);
      return s ? { kind: 'arduino', label, steps: s } : null;
    }
    case 'plc': {
      const s = steps(v['steps'], plcStep);
      return s ? { kind: 'plc', label, steps: s } : null;
    }
    default:
      return null;
  }
}

async function readProject(v: unknown, options: ImportOptions): Promise<Project | string> {
  if (!isObject(v)) return t('falta el proyecto');
  const result = await importProjectFile(JSON.stringify(v), options);
  if (!result.ok) return result.errors[0]?.message ?? t('el proyecto no es válido');
  return result.file.project;
}

function examRules(v: unknown): ExamRules | null {
  if (!isObject(v)) return null;
  const minutes = num(v['minutes']);
  if (minutes === null || minutes < MIN_EXAM_MINUTES || minutes > MAX_EXAM_MINUTES || typeof v['help'] !== 'boolean') return null;
  return { minutes, help: v['help'] };
}

async function readTask(doc: unknown, options: ImportOptions): Promise<Decoded<Task>> {
  if (!isObject(doc)) return { ok: false, message: t('El enlace no contiene una tarea.') };
  const title = str(doc['title'], 200);
  const instructions = str(doc['instructions']);
  const author = str(doc['author'], 100) ?? '';
  if (!title || instructions === null) return { ok: false, message: t('A la tarea le falta el título o el enunciado.') };
  const rawChecks = doc['checks'];
  if (!Array.isArray(rawChecks) || rawChecks.length === 0 || rawChecks.length > MAX_CHECKS) return { ok: false, message: t('La tarea no trae comprobaciones válidas.') };
  const checks: Check[] = [];
  for (const c of rawChecks) {
    const parsed = parseCheck(c);
    if (!parsed) return { ok: false, message: t('Una de las comprobaciones de la tarea no es válida.') };
    checks.push(parsed);
  }
  const project = await readProject(doc['project'], options);
  if (typeof project === 'string') return { ok: false, message: t('El proyecto de la tarea no es válido: {0}.', { 0: project }) };
  const exam = doc['exam'] === undefined ? undefined : examRules(doc['exam']);
  if (exam === null) return { ok: false, message: t('Las condiciones del examen no son válidas.') };
  return { ok: true, value: { title, instructions, author, project, checks, ...(exam ? { exam } : {}) } };
}

async function readEnvelope(payload: string, format: string): Promise<Decoded<Record<string, unknown>>> {
  let text: string;
  try {
    text = await decodeShare(payload);
  } catch {
    return { ok: false, message: t('El enlace está incompleto o dañado. Pide que te lo vuelvan a enviar entero.') };
  }
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    return { ok: false, message: t('El enlace no contiene datos válidos.') };
  }
  if (!isObject(doc) || doc['format'] !== format) return { ok: false, message: format === TASK_FORMAT ? t('El enlace no es una tarea de Electronics Lab.') : t('El enlace no es una entrega de Electronics Lab.') };
  if (doc['version'] !== 1) return { ok: false, message: t('El enlace es de una versión más nueva de la aplicación. Actualízala e inténtalo de nuevo.') };
  return { ok: true, value: doc };
}

export async function decodeTask(payload: string, options: ImportOptions = {}): Promise<Decoded<Task>> {
  const doc = await readEnvelope(payload, TASK_FORMAT);
  return doc.ok ? readTask(doc.value, options) : doc;
}

export async function decodeSubmission(payload: string, options: ImportOptions = {}): Promise<Decoded<Submission>> {
  const doc = await readEnvelope(payload, SUBMISSION_FORMAT);
  if (!doc.ok) return doc;
  const task = await readTask(doc.value['task'], options);
  if (!task.ok) return task;
  const student = str(doc.value['student'], 100);
  const submittedAt = str(doc.value['submittedAt'], 40);
  if (!student || !submittedAt || Number.isNaN(Date.parse(submittedAt))) return { ok: false, message: t('A la entrega le falta el nombre del alumno o la fecha.') };
  const project = await readProject(doc.value['project'], options);
  if (typeof project === 'string') return { ok: false, message: t('El proyecto entregado no es válido: {0}.', { 0: project }) };
  const rawExam = doc.value['exam'];
  let exam: Submission['exam'];
  if (rawExam !== undefined) {
    const startedAt = isObject(rawExam) ? str(rawExam['startedAt'], 40) : null;
    const reason = isObject(rawExam) ? rawExam['reason'] : null;
    if (!startedAt || Number.isNaN(Date.parse(startedAt)) || (reason !== 'submitted' && reason !== 'timeout')) return { ok: false, message: t('Los tiempos del examen no son válidos.') };
    exam = { startedAt, reason };
  }
  return { ok: true, value: { task: task.value, student, submittedAt, project, ...(exam ? { exam } : {}) } };
}

/** Identificador corto y estable de una tarea, para guardar la copia de trabajo del alumno. */
export function taskKey(payload: string): string {
  // FNV-1a de 32 bits: basta para distinguir las tareas de un mismo navegador.
  let h = 0x811c9dc5;
  for (let i = 0; i < payload.length; i++) {
    h ^= payload.codePointAt(i) ?? 0;
    h = Math.imul(h, 0x01000193);
  }
  return `tarea:${(h >>> 0).toString(36)}`;
}
