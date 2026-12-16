import type { ElementaryType } from './types.js';

export type FieldDir = 'in' | 'out' | 'internal';

export interface FbField {
  readonly name: string;
  readonly type: ElementaryType;
  readonly dir: FieldDir;
}

/**
 * Bloque de función estándar: sus campos ocupan posiciones consecutivas de memoria a partir
 * de la base de la instancia, en el orden de `fields`. `run` lee las entradas y escribe las
 * salidas y el estado interno; `now` es el tiempo del ciclo en ms.
 */
export interface FbType {
  readonly name: string;
  readonly fields: readonly FbField[];
  readonly doc: string;
  run(mem: Float64Array, base: number, now: number): void;
}

const f = (name: string, type: ElementaryType, dir: FieldDir): FbField => ({ name, type, dir });

const INT_MAX = 32_767;
const INT_MIN = -32_768;

/** TON: retardo a la conexión. Q sube cuando IN lleva PT ms a 1. */
const TON: FbType = {
  name: 'TON',
  doc: 'Retardo a la conexión: Q pasa a 1 cuando IN lleva el tiempo PT a 1; ET es el tiempo transcurrido.',
  fields: [f('IN', 'BOOL', 'in'), f('PT', 'TIME', 'in'), f('Q', 'BOOL', 'out'), f('ET', 'TIME', 'out'), f('START', 'TIME', 'internal'), f('M', 'BOOL', 'internal')],
  run(m, b, now) {
    const [IN, PT, Q, ET, START, M] = [b, b + 1, b + 2, b + 3, b + 4, b + 5];
    if (m[IN]) {
      if (!m[M]) m[START] = now;
      m[ET] = Math.min(now - (m[START] ?? now), m[PT] ?? 0);
      m[Q] = (m[ET] ?? 0) >= (m[PT] ?? 0) ? 1 : 0;
    } else {
      m[ET] = 0;
      m[Q] = 0;
    }
    m[M] = m[IN] ? 1 : 0;
  },
};

/** TOF: retardo a la desconexión. Q baja cuando IN lleva PT ms a 0. */
const TOF: FbType = {
  name: 'TOF',
  doc: 'Retardo a la desconexión: Q vale 1 con IN a 1 y sigue a 1 durante PT después de que IN baje.',
  fields: [f('IN', 'BOOL', 'in'), f('PT', 'TIME', 'in'), f('Q', 'BOOL', 'out'), f('ET', 'TIME', 'out'), f('START', 'TIME', 'internal'), f('M', 'BOOL', 'internal')],
  run(m, b, now) {
    const [IN, PT, Q, ET, START, M] = [b, b + 1, b + 2, b + 3, b + 4, b + 5];
    if (m[IN]) {
      m[Q] = 1;
      m[ET] = 0;
    } else if (m[Q]) {
      if (m[M]) m[START] = now;
      m[ET] = Math.min(now - (m[START] ?? now), m[PT] ?? 0);
      if ((m[ET] ?? 0) >= (m[PT] ?? 0)) m[Q] = 0;
    }
    m[M] = m[IN] ? 1 : 0;
  },
};

/** TP: impulso de duración PT al subir IN; no se puede redisparar mientras dura. */
const TP: FbType = {
  name: 'TP',
  doc: 'Impulso: al subir IN, Q vale 1 durante PT, aunque IN cambie mientras tanto.',
  fields: [f('IN', 'BOOL', 'in'), f('PT', 'TIME', 'in'), f('Q', 'BOOL', 'out'), f('ET', 'TIME', 'out'), f('START', 'TIME', 'internal'), f('M', 'BOOL', 'internal')],
  run(m, b, now) {
    const [IN, PT, Q, ET, START, M] = [b, b + 1, b + 2, b + 3, b + 4, b + 5];
    if (!m[Q] && m[IN] && !m[M] && (m[ET] ?? 0) === 0) {
      m[Q] = 1;
      m[START] = now;
    }
    if (m[Q]) {
      m[ET] = Math.min(now - (m[START] ?? now), m[PT] ?? 0);
      if ((m[ET] ?? 0) >= (m[PT] ?? 0)) m[Q] = 0;
    } else if (!m[IN]) {
      m[ET] = 0;
    }
    m[M] = m[IN] ? 1 : 0;
  },
};

const CTU: FbType = {
  name: 'CTU',
  doc: 'Contador ascendente: CV sube en cada flanco de subida de CU; R lo pone a 0; Q vale 1 cuando CV ≥ PV.',
  fields: [f('CU', 'BOOL', 'in'), f('R', 'BOOL', 'in'), f('PV', 'INT', 'in'), f('Q', 'BOOL', 'out'), f('CV', 'INT', 'out'), f('M', 'BOOL', 'internal')],
  run(m, b) {
    const [CU, R, PV, Q, CV, M] = [b, b + 1, b + 2, b + 3, b + 4, b + 5];
    if (m[R]) m[CV] = 0;
    else if (m[CU] && !m[M] && (m[CV] ?? 0) < INT_MAX) m[CV] = (m[CV] ?? 0) + 1;
    m[Q] = (m[CV] ?? 0) >= (m[PV] ?? 0) ? 1 : 0;
    m[M] = m[CU] ? 1 : 0;
  },
};

const CTD: FbType = {
  name: 'CTD',
  doc: 'Contador descendente: LD carga PV en CV; CV baja en cada flanco de subida de CD; Q vale 1 cuando CV ≤ 0.',
  fields: [f('CD', 'BOOL', 'in'), f('LD', 'BOOL', 'in'), f('PV', 'INT', 'in'), f('Q', 'BOOL', 'out'), f('CV', 'INT', 'out'), f('M', 'BOOL', 'internal')],
  run(m, b) {
    const [CD, LD, PV, Q, CV, M] = [b, b + 1, b + 2, b + 3, b + 4, b + 5];
    if (m[LD]) m[CV] = m[PV] ?? 0;
    else if (m[CD] && !m[M] && (m[CV] ?? 0) > INT_MIN) m[CV] = (m[CV] ?? 0) - 1;
    m[Q] = (m[CV] ?? 0) <= 0 ? 1 : 0;
    m[M] = m[CD] ? 1 : 0;
  },
};

const CTUD: FbType = {
  name: 'CTUD',
  doc: 'Contador ascendente y descendente: CU suma, CD resta, R pone a 0, LD carga PV; QU = CV ≥ PV y QD = CV ≤ 0.',
  fields: [
    f('CU', 'BOOL', 'in'),
    f('CD', 'BOOL', 'in'),
    f('R', 'BOOL', 'in'),
    f('LD', 'BOOL', 'in'),
    f('PV', 'INT', 'in'),
    f('QU', 'BOOL', 'out'),
    f('QD', 'BOOL', 'out'),
    f('CV', 'INT', 'out'),
    f('MU', 'BOOL', 'internal'),
    f('MD', 'BOOL', 'internal'),
  ],
  run(m, b) {
    const [CU, CD, R, LD, PV, QU, QD, CV, MU, MD] = [b, b + 1, b + 2, b + 3, b + 4, b + 5, b + 6, b + 7, b + 8, b + 9];
    const up = m[CU] && !m[MU];
    const down = m[CD] && !m[MD];
    if (m[R]) m[CV] = 0;
    else if (m[LD]) m[CV] = m[PV] ?? 0;
    else if (up && !down && (m[CV] ?? 0) < INT_MAX) m[CV] = (m[CV] ?? 0) + 1;
    else if (down && !up && (m[CV] ?? 0) > INT_MIN) m[CV] = (m[CV] ?? 0) - 1;
    m[QU] = (m[CV] ?? 0) >= (m[PV] ?? 0) ? 1 : 0;
    m[QD] = (m[CV] ?? 0) <= 0 ? 1 : 0;
    m[MU] = m[CU] ? 1 : 0;
    m[MD] = m[CD] ? 1 : 0;
  },
};

const R_TRIG: FbType = {
  name: 'R_TRIG',
  doc: 'Flanco de subida: Q vale 1 durante un ciclo cuando CLK pasa de 0 a 1.',
  fields: [f('CLK', 'BOOL', 'in'), f('Q', 'BOOL', 'out'), f('M', 'BOOL', 'internal')],
  run(m, b) {
    m[b + 1] = m[b] && !m[b + 2] ? 1 : 0;
    m[b + 2] = m[b] ? 1 : 0;
  },
};

const F_TRIG: FbType = {
  name: 'F_TRIG',
  doc: 'Flanco de bajada: Q vale 1 durante un ciclo cuando CLK pasa de 1 a 0.',
  fields: [f('CLK', 'BOOL', 'in'), f('Q', 'BOOL', 'out'), f('M', 'BOOL', 'internal')],
  run(m, b) {
    m[b + 1] = !m[b] && m[b + 2] ? 1 : 0;
    m[b + 2] = m[b] ? 1 : 0;
  },
};

const SR: FbType = {
  name: 'SR',
  doc: 'Biestable con prioridad a la activación: Q1 = S1 OR (NOT R AND Q1).',
  fields: [f('S1', 'BOOL', 'in'), f('R', 'BOOL', 'in'), f('Q1', 'BOOL', 'out')],
  run(m, b) {
    m[b + 2] = m[b] || (!m[b + 1] && m[b + 2]) ? 1 : 0;
  },
};

const RS: FbType = {
  name: 'RS',
  doc: 'Biestable con prioridad a la desactivación: Q1 = NOT R1 AND (S OR Q1).',
  fields: [f('S', 'BOOL', 'in'), f('R1', 'BOOL', 'in'), f('Q1', 'BOOL', 'out')],
  run(m, b) {
    m[b + 2] = !m[b + 1] && (m[b] || m[b + 2]) ? 1 : 0;
  },
};

export const FB_TYPES: ReadonlyMap<string, FbType> = new Map([TON, TOF, TP, CTU, CTD, CTUD, R_TRIG, F_TRIG, SR, RS].map((t) => [t.name, t]));

export const fieldIndex = (type: FbType, name: string): number => type.fields.findIndex((x) => x.name === name.toUpperCase());
