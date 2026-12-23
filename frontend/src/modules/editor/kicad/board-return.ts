import { buildNetlist, pinKey } from '@elab/netlist';
import type { ComponentDefinition } from '@elab/component-sdk';
import type { Circuit, ComponentInstance } from '@elab/schema';
import type { Resolver } from '../../../stores/circuit/geometry';
import type { PcbRules } from '../pcb/rules';
import type { OpenBoard } from './board-file';
import { parseValue } from './mapping';
import { unescape } from './reader';
import { symbolUuid, type FixedPart } from './schematic';
import { q, writeSexpr } from './sexpr';

/**
 * Devuelve a KiCad la placa que vino de allí: el mismo archivo, con las redes y las huellas
 * enlazadas al esquema que se exporta a la vez.
 */

/** Trozos del archivo que son hijos directos de la raíz: [principio, fin). */
function topLevel(text: string): [number, number][] {
  const out: [number, number][] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      for (i++; i < text.length && text[i] !== '"'; i++) if (text[i] === '\\') i++;
    } else if (c === '(') {
      if (++depth === 2) start = i;
    } else if (c === ')' && depth-- === 2) out.push([start, i + 1]);
  }
  return out;
}

/** Nombre nuevo de cada red de la placa, si le corresponde una sola del esquema y al revés. */
function renamed({ board, file }: OpenBoard, circuit: Circuit, resolve: Resolver, netNames: ReadonlyMap<string, string>): Map<string, string> {
  const { netOfPin } = buildNetlist(circuit, { resolve });
  const boardNet = new Map<string, string>(file.parts.flatMap((p) => p.pads.map((x) => [`${p.ref}.${x.number}`, x.net] as const)));
  const forward = new Map<string, Set<string>>();
  for (const l of board.links) {
    const from = boardNet.get(l.pad);
    const to = netNames.get(netOfPin.get(pinKey(l.componentId, l.pinId)) ?? '');
    if (from && to) forward.set(from, (forward.get(from) ?? new Set()).add(to));
  }
  const all = new Set(boardNet.values());
  const taken = new Map<string, number>();
  for (const names of forward.values()) for (const n of names) taken.set(n, (taken.get(n) ?? 0) + 1);
  const out = new Map<string, string>();
  for (const [from, [to = from, ...others]] of forward) if (others.length === 0 && taken.get(to) === 1) out.set(from, to);
  // Un nombre que ya usa otra red que se queda como está las uniría.
  for (let clash = true; clash; ) {
    clash = false;
    for (const [from, to] of out)
      if (to !== from && all.has(to) && (out.get(to) ?? to) === to) {
        out.delete(from);
        clash = true;
      }
  }
  return out;
}

export function returnBoard(open: OpenBoard, circuit: Circuit, name: string, resolve: Resolver, netNames: ReadonlyMap<string, string>): string {
  const { text, file, board } = open;
  const names = renamed(open, circuit, resolve, netNames);
  const alive = new Set(circuit.components.map((c) => c.id));
  const owner = new Map<string, string>();
  for (const l of board.links) {
    const ref = l.pad.slice(0, l.pad.lastIndexOf('.'));
    if (alive.has(l.componentId) && !owner.has(ref)) owner.set(ref, l.componentId);
  }
  const plain = (s: string): string => unescape(s.startsWith('"') ? s.slice(1, -1).replace(/\\(.)/g, '$1') : s);
  const withNets = (chunk: string): string =>
    chunk.replace(/\((net|net_name)( \d+)? ("(?:[^"\\]|\\.)*"|[^()\s"]+)/g, (whole, tag: string, code: string | undefined, value: string) => {
      // «(net 5)», en una pista, es el número de la red y no su nombre.
      const to = tag === 'net' && code === undefined && !value.startsWith('"') ? undefined : names.get(plain(value));
      return to === undefined ? whole : `(${tag}${code ?? ''} ${writeSexpr([q(to)]).slice(1, -1)}`;
    });

  let part = 0;
  let at = 0;
  const out: string[] = [];
  for (const [from, to] of topLevel(text)) {
    out.push(text.slice(at, from));
    let chunk = withNets(text.slice(from, to));
    if (/^\((footprint|module) /.test(chunk)) {
      const id = owner.get(file.parts[part++]?.ref ?? '');
      chunk = chunk.replace(/\(path (?:"[^"]*"|[^()\s]*)\)/, '');
      if (id !== undefined) chunk = chunk.replace(/^\((?:footprint|module) (?:"(?:[^"\\]|\\.)*"|[^()\s]+)/, (head) => `${head}(path "/${symbolUuid(name, id)}")`);
    }
    // Un elemento por línea: el archivo guardado viene en una sola.
    out.push('\n', chunk);
    at = to;
  }
  // KiCad no lee líneas de más de 1 MB, y el relleno de una zona las pasa.
  return `${out.join('')}${text.slice(at)}\n`.replace(/(\d\)) ?\(xy (?=-?\d)/g, '$1\n(xy ');
}

/** Si el valor escrito en la placa sigue valiendo: no lo han cambiado en el circuito o el simulador no lo tiene («1N4004»). */
function keepsValue(def: ComponentDefinition, inst: ComponentInstance, value: string): boolean {
  if (value === '') return false;
  const prop = def.properties.find((p) => p.key === def.valueProperty);
  if (prop?.type === 'enum') return !prop.options.some((o) => o.toLowerCase() === value.toLowerCase());
  if (prop?.type !== 'number') return true;
  const [before, now] = [parseValue(value), Number(inst.props[prop.key] ?? prop.default)];
  return before === null || Math.abs(before - now) <= Math.abs(now) * 1e-6;
}

/** Referencia y números de patilla que las piezas del circuito tienen en la placa. */
export function boardParts({ board, file }: OpenBoard, circuit: Circuit, resolve: Resolver): Map<string, FixedPart> {
  const byId = new Map(circuit.components.map((c) => [c.id, c]));
  const values = new Map(file.parts.map((p) => [p.ref, p.value]));
  const out = new Map<string, { ref: string; numbers: Map<string, string>; value?: string }>();
  for (const l of board.links) {
    const inst = byId.get(l.componentId);
    const def = inst && resolve(inst.typeId);
    if (!inst || !def) continue;
    const cut = l.pad.lastIndexOf('.');
    const ref = l.pad.slice(0, cut);
    const value = values.get(ref) ?? '';
    const part = out.get(inst.id) ?? { ref, numbers: new Map<string, string>(), ...(keepsValue(def, inst, value) ? { value } : {}) };
    part.numbers.set(l.pinId, l.pad.slice(cut + 1));
    out.set(l.componentId, part);
  }
  return out;
}

/** Huella de KiCad de cada pieza del circuito que está en la placa. */
export function boardFootprints({ board, file }: OpenBoard): Map<string, string> {
  const byRef = new Map(file.parts.map((p) => [p.ref, p.footprint]));
  return new Map(board.links.flatMap((l) => {
    const footprint = byRef.get(l.pad.slice(0, l.pad.lastIndexOf('.')));
    return footprint ? [[l.componentId, footprint] as const] : [];
  }));
}

/** Las reglas elegidas, sin pedir más de lo que la placa ya cumple. */
export function boardRules({ file }: OpenBoard, rules: PcbRules): PcbRules {
  const least = (from: number, values: readonly number[]): number => values.filter((v) => v > 0).reduce((a, b) => Math.min(a, b), from);
  const pads = file.parts.flatMap((p) => p.pads.filter((x) => x.drill > 0));
  return {
    ...rules,
    minTrace: least(rules.minTrace, file.tracks.map((s) => s.width)),
    minDrill: least(rules.minDrill, [...file.vias, ...pads].map((h) => h.drill)),
    minRing: least(rules.minRing, file.vias.map((v) => (v.size - v.drill) / 2)),
  };
}
