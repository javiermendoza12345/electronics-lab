import type { Check } from '@elab/academy';
import { parseEngineering } from '@elab/component-sdk';
import type { Project } from '@elab/schema';

/**
 * Comprobaciones que el profesor arma con un formulario. Cada fila se traduce a una `Check`
 * de la Academia, la misma que usan los tutoriales, las prácticas y los retos.
 */
export type RowKind = 'reading' | 'led' | 'actuator' | 'truth' | 'blink' | 'serial' | 'plc-output' | 'fixed';

export const ROW_KIND_LABELS: Readonly<Record<Exclude<RowKind, 'fixed'>, string>> = {
  reading: 'Lectura de un voltímetro o amperímetro',
  led: 'LED encendido o apagado',
  actuator: 'Motor, zumbador o relé',
  truth: 'Columna de la tabla de verdad (digital)',
  blink: 'Frecuencia de parpadeo de un LED (Arduino)',
  serial: 'Texto en el monitor serie (Arduino)',
  'plc-output': 'Salida del PLC tras pulsar una entrada',
};

export interface CheckRow {
  readonly key: number;
  readonly kind: RowKind;
  /** Texto que verá el alumno; vacío = se genera uno. */
  readonly label: string;
  readonly component: string;
  /** Valores numéricos como texto, con prefijos (p. ej. «3,3», «10m»). */
  readonly min: string;
  readonly max: string;
  readonly at: string;
  readonly lit: boolean;
  readonly text: string;
  /** PLC: bit de entrada que se pulsa, ms de espera y salida esperada. */
  readonly input: string;
  readonly output: string;
  /** Comprobación importada tal cual (de un reto). */
  readonly fixed?: Check;
}

let nextKey = 1;

export function newRow(kind: RowKind, component = '', fixed?: Check): CheckRow {
  return { key: nextKey++, kind, label: fixed?.label ?? '', component, min: '', max: '', at: '', lit: true, text: '', input: '0', output: '0', ...(fixed ? { fixed } : {}) };
}

/** Tipos de pieza que tiene sentido elegir en cada clase de comprobación. */
const COMPONENT_FILTER: Readonly<Partial<Record<RowKind, (typeId: string) => boolean>>> = {
  reading: (t) => t === 'instrument.voltmeter' || t === 'instrument.ammeter',
  led: (t) => t.startsWith('semiconductor.led'),
  blink: (t) => t.startsWith('semiconductor.led'),
  actuator: (t) => t.startsWith('actuator.') || t === 'electromechanical.relay',
  truth: (t) => t === 'logic.probe',
};

export function needsComponent(kind: RowKind): boolean {
  return COMPONENT_FILTER[kind] !== undefined;
}

/** Piezas del proyecto que se pueden comprobar con esta clase de fila (por referencia visible). */
export function componentOptions(project: Project | null, kind: RowKind): { readonly id: string; readonly ref: string }[] {
  const filter = COMPONENT_FILTER[kind];
  if (!project || !filter) return [];
  return project.circuit.components.filter((c) => filter(c.typeId)).map((c) => ({ id: c.id, ref: c.ref }));
}

const value = (text: string, unit: string): number | null => (text.trim() === '' ? null : parseEngineering(text, unit));

function rangeOf(row: CheckRow, unit: string): { min: number; max: number } | string {
  const min = value(row.min, unit);
  const max = value(row.max, unit);
  if (min === null || max === null) return 'escribe el mínimo y el máximo';
  if (min > max) return 'el mínimo es mayor que el máximo';
  return { min, max };
}

const refOf = (project: Project | null, id: string): string => project?.circuit.components.find((c) => c.id === id)?.ref ?? id;

/** Traduce una fila a una comprobación, o devuelve qué le falta. */
export function rowToCheck(row: CheckRow, project: Project | null): Check | string {
  if (row.kind === 'fixed') return row.fixed ? { ...row.fixed, label: row.label.trim() || row.fixed.label } : 'comprobación vacía';
  if (needsComponent(row.kind) && !row.component) return 'elige la pieza';
  const ref = refOf(project, row.component);
  const label = (auto: string): string => row.label.trim() || auto;
  switch (row.kind) {
    case 'reading': {
      const unit = project?.circuit.components.find((c) => c.id === row.component)?.typeId === 'instrument.ammeter' ? 'A' : 'V';
      const r = rangeOf(row, unit);
      if (typeof r === 'string') return r;
      const at = value(row.at, 's');
      if (row.at.trim() !== '' && (at === null || at < 0)) return 'el instante no es válido';
      return { kind: 'reading', label: label(`${ref} entre ${row.min} y ${row.max} ${unit}${at === null ? '' : ` a los ${row.at} s`}`), component: row.component, range: r, ...(at === null ? {} : { at }) };
    }
    case 'led':
      return { kind: 'led', label: label(`${ref} ${row.lit ? 'encendido' : 'apagado'}`), component: row.component, lit: row.lit };
    case 'actuator': {
      const r = rangeOf(row, '');
      if (typeof r === 'string') return r;
      return { kind: 'actuator', label: label(`${ref} entre ${row.min} y ${row.max}`), component: row.component, range: r };
    }
    case 'truth': {
      const column = row.text.trim().toUpperCase();
      if (!/^[01]+$/.test(column) || (column.length & (column.length - 1)) !== 0 || column.length < 2) return 'la columna debe tener 2, 4, 8… ceros y unos';
      return { kind: 'truth-table', label: label(`Columna de ${ref}: ${column}`), component: row.component, column };
    }
    case 'blink': {
      const r = rangeOf(row, 'Hz');
      if (typeof r === 'string') return r;
      if (r.max > 100) return 'hasta 100 Hz';
      return { kind: 'arduino', label: label(`${ref} parpadea entre ${row.min} y ${row.max} Hz`), steps: [{ run: 0.1 }, { expectBlink: row.component, window: 3, range: r }] };
    }
    case 'serial': {
      const text = row.text;
      if (text.trim() === '') return 'escribe el texto esperado';
      const seconds = value(row.at, 's') ?? 2;
      if (!(seconds > 0 && seconds <= 30)) return 'el tiempo debe estar entre 0 y 30 s';
      return { kind: 'arduino', label: label(`El monitor serie muestra «${text.trim()}»`), steps: [{ run: seconds }, { expectSerial: text }] };
    }
    case 'plc-output': {
      const input = Number(row.input);
      const output = Number(row.output);
      const wait = value(row.at, 'ms') ?? 100;
      if (!Number.isInteger(input) || input < 0 || input > 7 || !Number.isInteger(output) || output < 0 || output > 7) return 'entradas y salidas de 0 a 7';
      if (!(wait > 0 && wait <= 120_000)) return 'la espera debe estar entre 0 y 120 000 ms';
      return {
        kind: 'plc',
        label: label(`Tras pulsar %IX0.${input}, %QX0.${output} ${row.lit ? 'activada' : 'desactivada'}`),
        steps: [{ run: 50 }, { operate: input, on: true }, { run: 50 }, { operate: input, on: false }, { run: wait }, { expectOutput: output, on: row.lit }],
      };
    }
  }
}
