import { diodeCurrent, GROUND, type AnalogCircuit, type AnalogResult } from '@elab/analog';
import { formatEngineering } from '@elab/component-sdk';
import type { Circuit, WireEnd } from '@elab/schema';
import { t } from '../../app/i18n';

/** Valor de una red en el resultado: el punto de operación o el último instante del transitorio. */
function sample(series: Float64Array | undefined): number {
  return series && series.length > 0 ? (series[series.length - 1] ?? Number.NaN) : Number.NaN;
}

/** Corriente que atraviesa el componente (de su primer pin al segundo), si es de dos terminales. */
function componentCurrent(analog: AnalogCircuit, result: AnalogResult, componentId: string): number | undefined {
  const v = (net: string): number => (net === GROUND ? 0 : sample(result.voltages[net]));
  const elements = analog.elements.filter((e) => e.componentId === componentId);
  if (elements.length !== 1) return undefined;
  const [e] = elements;
  if (!e) return undefined;
  switch (e.kind) {
    case 'R':
      return (v(e.a) - v(e.b)) / e.value;
    case 'V':
    case 'L':
      return sample(result.currents[e.name]);
    case 'D':
      return diodeCurrent(e.model, v(e.a) - v(e.k));
    default:
      return undefined;
  }
}

/**
 * Lo que marcaría una sonda en un cable: la tensión de su red respecto a tierra y la
 * corriente de los componentes de dos terminales a los que llega.
 */
export function wireProbe(input: {
  readonly circuit: Circuit;
  readonly wireId: string;
  readonly net: string | undefined;
  readonly analog: AnalogCircuit | null;
  readonly result: AnalogResult | null;
}): string[] | null {
  const wire = input.circuit.wires.find((w) => w.id === input.wireId);
  if (!wire || input.net === undefined) return null;
  const { analog, result } = input;
  const name = input.net === GROUND ? 'tierra' : input.net;
  if (!analog || !result || (result.analysis !== 'op' && result.analysis !== 'tran')) return [t('Red {0}', { 0: name }), t('Simula el punto de operación para medir')];
  const lines = [t('Red {0}: {1}', { 0: name, 1: formatEngineering(input.net === GROUND ? 0 : sample(result.voltages[input.net]), 'V', 4) })];
  const ends: WireEnd[] = [wire.from, wire.to];
  for (const end of ends) {
    if ('junctionId' in end) continue;
    const comp = input.circuit.components.find((c) => c.id === end.componentId);
    const i = comp ? componentCurrent(analog, result, comp.id) : undefined;
    if (comp && i !== undefined && Number.isFinite(i)) lines.push(`I(${comp.ref}) = ${formatEngineering(Math.abs(i), 'A', 3)}`);
  }
  if (result.analysis === 'tran') lines.push(t('(al final del transitorio)'));
  return lines;
}
