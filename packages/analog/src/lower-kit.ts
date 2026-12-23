import type { Element, PeripheralBinding } from './ir.js';
import type { LowerContext } from './lower.js';

/** Ayudas para traducir componentes compuestos: elementos con nombre propio, nodos internos y periféricos. */

type Body = Element extends infer E ? (E extends Element ? Omit<E, 'componentId' | 'name'> : never) : never;

/** Añade un elemento con nombre único derivado de la referencia y, opcionalmente, una parte. */
export function add(c: LowerContext, letter: string, suffix: string, body: Body, part?: string): string {
  const name = c.name(letter, suffix ? `${c.inst.ref}_${suffix}` : c.inst.ref);
  c.out.elements.push({ ...c.base, ...(part === undefined ? {} : { part }), name, ...body } as Element);
  return name;
}

export const inner = (c: LowerContext, part: string): string => `${c.inst.id}~${part}`;

/**
 * Periférico atendido por la co-simulación: su consumo como resistencias y, en tiempo
 * real, un elemento `P` por cada pin que el periférico conduce (eco, datos del DHT).
 */
export function peripheral(c: LowerContext, device: PeripheralBinding['device'], pins: readonly string[], outputs: readonly string[], supplyOhms: number, params: Readonly<Record<string, number>>): void {
  add(c, 'R', 'consumo', { kind: 'R', a: c.net('VCC'), b: c.net('GND'), value: supplyOhms });
  if (!c.realtime) return;
  const nets: Record<string, string> = {};
  for (const pin of pins) nets[pin] = c.net(pin);
  const drivers: Record<string, string> = {};
  for (const pin of outputs) drivers[pin] = add(c, 'P', pin, { kind: 'P', node: c.net(pin), pin });
  c.out.peripherals.push({ componentId: c.inst.id, ref: c.inst.ref, device, nets, drivers, params });
}
