import { L1, LOGIC_TEXT, LX, busValue, type DigitalResult, type DigitalCircuit, type Logic } from '@elab/digital';

const netValue = (result: DigitalResult, net: string | null): Logic => (net ? (result.final[net] ?? LX) : LX);

/**
 * Lecturas que se pintan en el lienzo al final de una simulación digital: el valor de cada
 * sonda ("0", "1", "X" o "Z") y el dígito de cada visualizador hexadecimal.
 */
export function digitalReadings(circuit: DigitalCircuit, result: DigitalResult): Map<string, string> {
  const out = new Map<string, string>();
  for (const d of circuit.devices) {
    if (d.model === 'PROBE') out.set(d.componentId, LOGIC_TEXT[netValue(result, d.inputs[0] ?? null)]);
    else if (d.model === 'HEX') {
      const v = busValue(d.inputs.map((n) => netValue(result, n)));
      out.set(d.componentId, v === null ? 'X' : v.toString(16).toUpperCase());
    }
  }
  return out;
}

/** Sondas lógicas que terminan en 1: se iluminan en el lienzo. */
export function litProbes(circuit: DigitalCircuit, result: DigitalResult): Set<string> {
  return new Set(circuit.devices.filter((d) => d.model === 'PROBE' && netValue(result, d.inputs[0] ?? null) === L1).map((d) => d.componentId));
}
