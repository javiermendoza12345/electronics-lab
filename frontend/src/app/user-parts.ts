import { PRIMITIVE_PORTS, type ImportedModel } from '@elab/analog';
import { isUserType, partDefinition } from '@elab/catalog';
import type { ComponentDefinition, SymbolShape } from '@elab/component-sdk';
import type { Circuit, LibraryPart, Project, SymbolShapeData } from '@elab/schema';
import { useSyncExternalStore } from 'react';
import { expandBlocks } from './blocks';

/**
 * Piezas propias registradas en esta pestaña: las de «Mi biblioteca» (guardadas en el
 * navegador) y las que traen los proyectos abiertos. El catálogo de la aplicación las
 * resuelve como cualquier otra pieza.
 */

const parts = new Map<string, LibraryPart>();
const defs = new Map<string, ComponentDefinition>();
const listeners = new Set<() => void>();
let version = 0;

const notify = (): void => {
  version++;
  for (const l of listeners) l();
};

/** Registra (o actualiza) piezas. Una pieza inválida se ignora y se devuelve su error. */
export function registerParts(list: readonly LibraryPart[], options: { readonly replace?: boolean } = {}): string[] {
  const errors: string[] = [];
  let changed = false;
  for (const part of list) {
    const known = parts.get(part.typeId);
    // Un proyecto viejo no pisa una versión más nueva de la misma pieza.
    if (known && !options.replace && known.version >= part.version) continue;
    try {
      const def = partDefinition(part);
      parts.set(part.typeId, part);
      defs.set(part.typeId, def);
      changed = true;
    } catch (e) {
      errors.push(`${part.name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (changed) notify();
  return errors;
}

export function unregisterPart(typeId: string): void {
  if (parts.delete(typeId)) {
    defs.delete(typeId);
    notify();
  }
}

export const userDefinition = (typeId: string): ComponentDefinition | undefined => defs.get(typeId);
export const userPart = (typeId: string): LibraryPart | undefined => parts.get(typeId);
export const userParts = (): LibraryPart[] => [...parts.values()].sort((a, b) => a.name.localeCompare(b.name, 'es'));

const subscribe = (l: () => void): (() => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Número que cambia cada vez que cambia alguna pieza propia (para volver a pintar). */
export const usePartsVersion = (): number => useSyncExternalStore(subscribe, () => version);

/** El circuito con sus bloques sustituidos por su contenido, listo para simular. */
export const expandCircuit = (circuit: Circuit): Circuit => expandBlocks(circuit, userPart);

/** Piezas propias que usa un circuito, incluidas las que usan sus bloques. */
export function partsUsedBy(circuit: Circuit, lookup: (typeId: string) => LibraryPart | undefined = userPart): LibraryPart[] {
  const found = new Map<string, LibraryPart>();
  const visit = (c: Circuit): void => {
    for (const inst of c.components) {
      if (!isUserType(inst.typeId) || found.has(inst.typeId)) continue;
      const part = lookup(inst.typeId);
      if (!part) continue;
      found.set(inst.typeId, part);
      if (part.model.kind === 'block') visit(part.model.circuit);
    }
  };
  visit(circuit);
  return [...found.values()];
}

/** El proyecto con la definición de las piezas propias que usa: así viaja completo. */
export function withLibrary(project: Project): Project {
  const library = partsUsedBy(project.circuit);
  if (library.length > 0) return { ...project, library };
  if (project.library === undefined) return project;
  const copy = { ...project };
  delete copy.library;
  return copy;
}

// ───────────────────────── Símbolos ─────────────────────────

/** Copia editable de los trazos de un símbolo del SDK. */
export const shapeData = (shapes: readonly SymbolShape[]): SymbolShapeData[] => shapes.map((s) => ('points' in s ? { ...s, points: [...s.points] } : { ...s }));

const t = (x: number, y: number, text: string, size?: number): SymbolShapeData => (size === undefined ? { type: 'text', x, y, text } : { type: 'text', x, y, text, size });

/**
 * Símbolo de caja para un subcircuito: la mitad de los puertos a la izquierda y el resto a
 * la derecha, con el nombre de cada uno por dentro y el de la pieza encima.
 */
export function boxSymbol(name: string, labels: readonly string[]): Pick<LibraryPart, 'pins' | 'symbol'> {
  const left = Math.ceil(labels.length / 2);
  const rows = Math.max(left, labels.length - left, 1);
  const longest = Math.max(2, ...labels.map((l) => l.length));
  const width = Math.min(16, Math.max(6, 2 * Math.ceil((longest * 2 * 0.62 + 2) / 2)));
  const height = rows * 2;
  const pins = labels.map((label, i) => {
    const onLeft = i < left;
    const row = onLeft ? i : i - left;
    return { id: pinId(label, i), label, position: { x: onLeft ? 0 : width, y: row * 2 } };
  });
  const shapes: SymbolShapeData[] = [
    { type: 'rect', x: 1, y: -1, width: width - 2, height },
    t(width / 2, -1.7, name.slice(0, 24), 10),
    ...pins.map((p) => t(p.position.x === 0 ? 1.4 + p.label.length * 0.3 : width - 1.4 - p.label.length * 0.3, p.position.y, p.label.slice(0, 10), 8)),
  ];
  return { pins: uniquePins(pins), symbol: { width, height, shapes } };
}

/** Identificador de pin válido a partir de su nombre. */
function pinId(label: string, i: number): string {
  const clean = label.replace(/[^A-Za-z0-9_+-]/g, '').slice(0, 16);
  return clean === '' ? `P${i + 1}` : clean;
}

function uniquePins<T extends { id: string }>(pins: readonly T[]): T[] {
  const seen = new Set<string>();
  return pins.map((p, i) => {
    let id = p.id;
    for (let n = 2; seen.has(id); n++) id = `${p.id.slice(0, 12)}_${n}`;
    seen.add(id);
    return id === p.id ? p : { ...p, id: id || `P${i + 1}` };
  });
}

/** Pieza del catálogo cuyo símbolo se reutiliza para un `.model` importado. */
const PRIMITIVE_SYMBOL: Readonly<Record<Exclude<ImportedModel['kind'], 'subckt'>, { typeId: string; prefix: string }>> = {
  D: { typeId: 'semiconductor.diode', prefix: 'D' },
  NPN: { typeId: 'semiconductor.npn', prefix: 'Q' },
  PNP: { typeId: 'semiconductor.pnp', prefix: 'Q' },
  NMOS: { typeId: 'semiconductor.nmos', prefix: 'M' },
  PMOS: { typeId: 'semiconductor.pmos', prefix: 'M' },
  VDMOS: { typeId: 'semiconductor.nmos', prefix: 'M' },
  NJF: { typeId: 'semiconductor.nmos', prefix: 'J' },
  PJF: { typeId: 'semiconductor.pmos', prefix: 'J' },
};

const slug = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'pieza';

/** typeId nuevo y único para una pieza propia. */
export function newTypeId(name: string, random: () => string = () => globalThis.crypto.randomUUID().slice(0, 8)): string {
  return `user.${slug(name)}-${random().toLowerCase().replace(/[^a-z0-9]/g, '')}`;
}

/**
 * Pieza a partir de un modelo importado. Los `.model` de diodo, bipolar, MOSFET o JFET
 * reutilizan el símbolo de la pieza equivalente del catálogo; un `.subckt` lleva una caja.
 */
export function partFromImport(model: ImportedModel, resolve: (typeId: string) => ComponentDefinition | undefined, typeId = newTypeId(model.name)): LibraryPart {
  const base = { typeId, version: 1, name: model.name.slice(0, 64), description: model.description.slice(0, 2000), params: model.params.map((p) => ({ key: p.key, label: p.key, default: p.default })) };
  if (model.kind !== 'subckt') {
    const like = PRIMITIVE_SYMBOL[model.kind];
    const def = resolve(like.typeId);
    if (def) {
      const ports = PRIMITIVE_PORTS[model.kind];
      return {
        ...base,
        refPrefix: like.prefix,
        pins: def.pins.map((p) => ({ id: p.id, label: p.label, position: p.position })),
        symbol: { width: def.symbol.width, height: def.symbol.height, shapes: shapeData(def.symbol.shapes) },
        model: { kind: 'spice', subckt: model.subckt, text: model.text, ports: [...ports] },
      };
    }
  }
  const box = boxSymbol(model.name, model.ports);
  return { ...base, refPrefix: 'U', ...box, model: { kind: 'spice', subckt: model.subckt, text: model.text, ports: box.pins.map((p) => p.id) } };
}
