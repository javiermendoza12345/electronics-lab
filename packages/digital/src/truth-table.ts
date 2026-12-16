import { SEQUENTIAL } from './behavior.js';
import type { Device, DigitalCircuit } from './ir.js';
import { LX, type Logic } from './logic.js';
import { DigitalError, DigitalSimulator } from './simulator.js';

/** Entradas como máximo en una tabla de verdad (2^10 = 1024 filas). */
export const MAX_TABLE_INPUTS = 10;
/** Tiempo que se deja asentar cada combinación: mucho más que cualquier cadena de compuertas. */
const SETTLE_NS = 100_000;

export interface TruthTable {
  /** Referencias de las entradas lógicas, de la más significativa a la menos. */
  readonly inputs: readonly string[];
  /** Referencias de las sondas. */
  readonly outputs: readonly string[];
  /** Una fila por combinación, en orden binario: valores de entradas y de salidas. */
  readonly rows: readonly { readonly in: readonly (0 | 1)[]; readonly out: readonly Logic[] }[];
  /** Combinaciones en las que el circuito no llega a un valor estable. */
  readonly unstable: readonly number[];
}

const byRef = (a: Device, b: Device): number => a.ref.localeCompare(b.ref, 'es', { numeric: true });

/**
 * Tabla de verdad de un circuito combinacional: prueba todas las combinaciones de sus
 * entradas lógicas y lee las sondas una vez asentado el circuito.
 */
export function truthTable(circuit: DigitalCircuit): TruthTable {
  const sequential = circuit.devices.find((d) => SEQUENTIAL.has(d.model));
  if (sequential) {
    throw new DigitalError(`${sequential.ref} tiene memoria o es un reloj: la tabla de verdad es para circuitos combinacionales. Usa el cronograma.`);
  }
  const inputs = circuit.devices.filter((d) => d.model === 'SWITCH').sort(byRef);
  const outputs = circuit.devices.filter((d) => d.model === 'PROBE').sort(byRef);
  if (inputs.length === 0) throw new DigitalError('Añade al menos una entrada lógica.');
  if (outputs.length === 0) throw new DigitalError('Añade al menos una sonda lógica para ver las salidas.');
  if (inputs.length > MAX_TABLE_INPUTS) throw new DigitalError(`Demasiadas entradas (${inputs.length}); el máximo es ${MAX_TABLE_INPUTS}.`);

  const rows: { in: (0 | 1)[]; out: Logic[] }[] = [];
  const unstable: number[] = [];
  const n = inputs.length;
  for (let combo = 0; combo < 1 << n; combo++) {
    const bits = inputs.map((_d, i) => ((combo >> (n - 1 - i)) & 1) as 0 | 1);
    const values = new Map(inputs.map((d, i) => [d.componentId, bits[i] ?? 0]));
    const devices = circuit.devices.map((d) => (d.model === 'SWITCH' ? { ...d, params: { ...d.params, value: values.get(d.componentId) ?? 0 } } : d));
    const result = new DigitalSimulator({ ...circuit, devices }).run({ stop: SETTLE_NS, record: false });
    if (result.unsettled || result.truncated) unstable.push(combo);
    rows.push({ in: bits, out: outputs.map((p) => (p.inputs[0] ? (result.final[p.inputs[0]] ?? LX) : LX)) });
  }
  return { inputs: inputs.map((d) => d.ref), outputs: outputs.map((d) => d.ref), rows, unstable };
}
