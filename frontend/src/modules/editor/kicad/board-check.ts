import { buildNetlist, pinKey } from '@elab/netlist';
import type { Circuit } from '@elab/schema';
import { t } from '../../../app/i18n';
import type { Point, Resolver } from '../../../stores/circuit/geometry';
import type { DrcIssue } from '../pcb/drc';
import { isExternal, isSkipped, pinName, PITCH_MM } from '../pcb/layout';
import type { OpenBoard } from './board-file';
import { circuitParts } from './pcb-reader';

/**
 * Compara la placa importada con el circuito, que puede haber cambiado después: piezas que
 * faltan en uno de los dos y conexiones que no coinciden.
 */
export function checkBoard({ board, file }: OpenBoard, circuit: Circuit, resolve: Resolver, center: Point): DrcIssue[] {
  const issues: DrcIssue[] = [];
  const add = (severity: DrcIssue['severity'], at: Point, text: string) => issues.push({ severity, kind: 'circuit', at, text });

  const pads = new Map<string, { readonly net: string; readonly at: Point }>();
  for (const p of file.parts) for (const pad of p.pads) if (pad.layers.length > 0 && !pads.has(`${p.ref}.${pad.number}`)) pads.set(`${p.ref}.${pad.number}`, { net: pad.net, at: { x: pad.at.x / PITCH_MM, y: pad.at.y / PITCH_MM } });

  const byId = new Map(circuit.components.map((c) => [c.id, c]));
  const { netOfPin } = buildNetlist(circuit, { resolve });
  interface Pair {
    readonly name: string;
    readonly circuitNet: string;
    readonly boardNet: string;
    readonly at: Point;
  }
  const pairs: Pair[] = [];
  const onBoard = new Set<string>();
  const used = new Set<string>();
  for (const l of board.links) {
    const inst = byId.get(l.componentId);
    const pin = inst && resolve(inst.typeId)?.pins.find((p) => p.id === l.pinId);
    const pad = pads.get(l.pad);
    if (!inst || !pin || !pad) continue;
    onBoard.add(inst.id);
    used.add(l.pad.slice(0, l.pad.lastIndexOf('.')));
    // Sin red, cada pin y cada pad están solos.
    pairs.push({ name: pinName(inst.ref, pin), circuitNet: netOfPin.get(pinKey(inst.id, pin.id)) ?? `libre ${l.componentId} ${l.pinId}`, boardNet: pad.net || `libre ${l.pad}`, at: pad.at });
  }

  /** Primer par de pines que `group` junta y `other` separa, uno por red. */
  const differ = (group: 'circuitNet' | 'boardNet', other: 'circuitNet' | 'boardNet', text: (a: string, b: string) => string) => {
    const first = new Map<string, Pair>();
    const told = new Set<string>();
    for (const p of pairs) {
      const known = first.get(p[group]);
      if (!known) first.set(p[group], p);
      else if (known[other] !== p[other] && !told.has(p[group])) {
        told.add(p[group]);
        add('error', p.at, text(known.name, p.name));
      }
    }
  };
  differ('circuitNet', 'boardNet', (a, b) => t('{0} y {1} van unidos en el circuito, pero no en la placa.', { 0: a, 1: b }));
  differ('boardNet', 'circuitNet', (a, b) => t('{0} y {1} van unidos en la placa, pero no en el circuito.', { 0: a, 1: b }));

  for (const c of circuit.components) {
    const def = resolve(c.typeId);
    if (def && def.pins.length > 0 && !onBoard.has(c.id) && !isSkipped(c.typeId) && !isExternal(c.typeId)) add('warning', center, t('{0} está en el circuito, pero no en la placa.', { 0: c.ref }));
  }
  for (const p of circuitParts(file)) {
    const pad = p.pads.find((x) => x.net !== '');
    if (pad && !used.has(p.ref)) add('warning', { x: pad.at.x / PITCH_MM, y: pad.at.y / PITCH_MM }, t('{0} está en la placa, pero no en el circuito.', { 0: p.ref || p.value }));
  }
  if (file.unfilled > 0) add('error', center, t('Hay {0} zonas de cobre sin rellenar: abre la placa en KiCad, pulsa B, guárdala y vuelve a traerla.', { 0: file.unfilled }));
  if (file.openOutline) add('warning', center, t('El borde de la placa no está cerrado: se ha usado un rectángulo alrededor de todo.'));
  return issues;
}
