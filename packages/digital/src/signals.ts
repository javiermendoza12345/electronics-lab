import type { Device, DigitalCircuit } from './ir.js';
import { L0, L1, LZ, type Logic } from './logic.js';
import type { Wave } from './simulator.js';

/** Señal que se muestra en el cronograma: un bit o un bus de 4 bits (visualizador). */
export interface DigitalSignal {
  readonly id: string;
  readonly componentId: string;
  readonly label: string;
  /** Redes de la señal; en un bus, del bit 0 al 3. null si el pin no está conectado. */
  readonly nets: readonly (string | null)[];
  readonly bus: boolean;
}

const ORDER: Readonly<Record<string, number>> = { CLOCK: 0, SWITCH: 1, PROBE: 2, HEX: 3 };
const byRef = (a: Device, b: Device): number => a.ref.localeCompare(b.ref, 'es', { numeric: true });

/** Relojes, entradas, sondas y visualizadores, en ese orden. */
export function digitalSignals(circuit: DigitalCircuit): DigitalSignal[] {
  return circuit.devices
    .filter((d) => ORDER[d.model] !== undefined)
    .sort((a, b) => (ORDER[a.model] ?? 9) - (ORDER[b.model] ?? 9) || byRef(a, b))
    .map((d) => {
      const nets = d.model === 'CLOCK' || d.model === 'SWITCH' ? d.outputs : d.inputs;
      return { id: d.componentId, componentId: d.componentId, label: d.ref, nets, bus: d.model === 'HEX' };
    });
}

/** Valor de una forma de onda en el instante t. */
export function valueAt(wave: Wave | undefined, t: number): Logic {
  if (!wave) return LZ;
  let lo = 0;
  let hi = wave.t.length - 1;
  if (hi < 0 || t < (wave.t[0] ?? 0)) return LZ;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((wave.t[mid] ?? 0) <= t) lo = mid;
    else hi = mid - 1;
  }
  return wave.v[lo] ?? LZ;
}

/** Número de 0 a 15 de un bus de 4 bits, o null si algún bit es X o Z. */
export function busValue(bits: readonly Logic[]): number | null {
  let n = 0;
  for (let i = 0; i < bits.length; i++) {
    const b = bits[i];
    if (b === L1) n |= 1 << i;
    else if (b !== L0) return null;
  }
  return n;
}

