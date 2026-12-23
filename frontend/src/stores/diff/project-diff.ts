import { formatEngineering, type ComponentDefinition } from '@elab/component-sdk';
import type { Circuit, ComponentInstance, Project, PropertyValue, Wire, WireEnd } from '@elab/schema';
import { t } from '../../app/i18n';
import { stableJson } from '../../storage/content-key';
import type { Resolver } from '../circuit/geometry';
import { sameEnd } from '../circuit/operations';
import { key, type ItemKey } from '../circuit/selection';
import { HEX_FILE } from '../programs';
import { diffLines, type DiffLine } from './line-diff';

/** `moved`: sigue igual eléctricamente, pero en otro sitio u orientación. */
export type ChangeKind = 'added' | 'removed' | 'changed' | 'moved';

export interface CircuitChange {
  readonly kind: ChangeKind;
  readonly item: ItemKey;
  readonly text: string;
}

export interface CodeChange {
  readonly title: string;
  readonly lines: readonly DiffLine[];
}

export interface ProjectDiff {
  /** Elementos del circuito que cambian, para colorearlos en el dibujo. */
  readonly items: ReadonlyMap<ItemKey, ChangeKind>;
  readonly changes: readonly CircuitChange[];
  readonly code: readonly CodeChange[];
  /** Otros cambios (análisis elegido, variables del PLC…), en una línea cada uno. */
  readonly other: readonly string[];
  readonly empty: boolean;
}

const EMPTY_WIRE_TEXT = '?';

function showValue(def: ComponentDefinition | undefined, prop: string, value: PropertyValue | undefined): string {
  if (value === undefined) return '—';
  const p = def?.properties.find((x) => x.key === prop);
  if (typeof value === 'number') return formatEngineering(value, p?.type === 'number' ? (p.unit ?? '') : '');
  if (typeof value === 'boolean') return value ? t('sí') : t('no');
  return value;
}

function describe(c: ComponentInstance, resolve: Resolver): string {
  const def = resolve(c.typeId);
  const value = def?.valueProperty ? (c.props[def.valueProperty] ?? def.properties.find((p) => p.key === def.valueProperty)?.default) : undefined;
  const name = def?.name ?? c.typeId;
  return value === undefined || !def?.valueProperty ? `${c.ref} (${name})` : `${c.ref} (${name}, ${showValue(def, def.valueProperty, value)})`;
}

function componentChanges(a: ComponentInstance, b: ComponentInstance, resolve: Resolver): CircuitChange | null {
  const item = key('c', b.id);
  const def = resolve(b.typeId);
  const parts: string[] = [];
  if (a.ref !== b.ref) parts.push(t('antes se llamaba {0}', { 0: a.ref }));
  if (a.typeId !== b.typeId) parts.push(`${resolve(a.typeId)?.name ?? a.typeId} → ${def?.name ?? b.typeId}`);
  for (const prop of new Set([...Object.keys(a.props), ...Object.keys(b.props)])) {
    if (a.props[prop] === b.props[prop]) continue;
    const label = def?.properties.find((p) => p.key === prop)?.label ?? prop;
    parts.push(`${label}: ${showValue(def, prop, a.props[prop])} → ${showValue(def, prop, b.props[prop])}`);
  }
  if (parts.length > 0) return { kind: 'changed', item, text: `${b.ref}: ${parts.join('; ')}` };
  const turned = a.rotation !== b.rotation || a.flipped !== b.flipped;
  if (turned) return { kind: 'moved', item, text: t('{0} girado o reflejado', { 0: b.ref }) };
  if (a.position.x !== b.position.x || a.position.y !== b.position.y) return { kind: 'moved', item, text: t('{0} movido', { 0: b.ref }) };
  return null;
}

/** Nombre de un extremo: «R1.2» o «unión». */
function endName(end: WireEnd, refs: ReadonlyMap<string, string>): string {
  if ('junctionId' in end) return t('unión');
  return `${refs.get(end.componentId) ?? EMPTY_WIRE_TEXT}.${end.pinId}`;
}

const wireName = (w: Wire, refs: ReadonlyMap<string, string>): string => `${endName(w.from, refs)} – ${endName(w.to, refs)}`;

interface Pair<T> {
  readonly before: T | undefined;
  readonly after: T | undefined;
}

/** Empareja por id: primero lo que hay ahora y al final lo que desapareció. */
function pairs<T extends { readonly id: string }>(before: readonly T[], after: readonly T[]): Pair<T>[] {
  const old = new Map(before.map((x) => [x.id, x]));
  const ids = new Set(after.map((x) => x.id));
  return [...after.map((x) => ({ before: old.get(x.id), after: x })), ...before.filter((x) => !ids.has(x.id)).map((x) => ({ before: x, after: undefined }))];
}

type Add = (kind: ChangeKind, item: ItemKey, text: string | null) => void;

function diffComponents(before: Circuit, after: Circuit, resolve: Resolver, add: Add): void {
  for (const { before: a, after: b } of pairs(before.components, after.components)) {
    if (a && b) {
      const change = a === b ? null : componentChanges(a, b, resolve);
      if (change) add(change.kind, change.item, change.text);
    } else if (b) add('added', key('c', b.id), describe(b, resolve));
    else if (a) add('removed', key('c', a.id), describe(a, resolve));
  }
}

function diffWires(before: Circuit, after: Circuit, add: Add): void {
  const oldRefs = new Map(before.components.map((c) => [c.id, c.ref]));
  const newRefs = new Map(after.components.map((c) => [c.id, c.ref]));
  for (const { before: a, after: b } of pairs(before.wires, after.wires)) {
    if (a && b) {
      if (!sameEnd(a.from, b.from) || !sameEnd(a.to, b.to)) add('changed', key('w', b.id), t('Cable {0}, antes {1}', { 0: wireName(b, newRefs), 1: wireName(a, oldRefs) }));
      // Un cable que solo cambia de recorrido o de color se ve en el dibujo; no alarga la lista.
      else if (stableJson(a) !== stableJson(b)) add('moved', key('w', b.id), null);
    } else if (b) add('added', key('w', b.id), t('Cable {0}', { 0: wireName(b, newRefs) }));
    else if (a) add('removed', key('w', a.id), t('Cable {0}', { 0: wireName(a, oldRefs) }));
  }
}

function diffLabels(before: Circuit, after: Circuit, add: Add): void {
  for (const { before: a, after: b } of pairs(before.labels, after.labels)) {
    if (a && b) {
      if (a.name !== b.name) add('changed', key('l', b.id), t('Etiqueta {0} → {1}', { 0: a.name, 1: b.name }));
    } else if (b) add('added', key('l', b.id), t('Etiqueta {0}', { 0: b.name }));
    else if (a) add('removed', key('l', a.id), t('Etiqueta {0}', { 0: a.name }));
  }
}

export function diffCircuits(before: Circuit, after: Circuit, resolve: Resolver): { items: Map<ItemKey, ChangeKind>; changes: CircuitChange[] } {
  const items = new Map<ItemKey, ChangeKind>();
  const changes: CircuitChange[] = [];
  const add: Add = (kind, item, text) => {
    items.set(item, kind);
    if (text !== null) changes.push({ kind, item, text });
  };
  diffComponents(before, after, resolve, add);
  diffWires(before, after, add);
  diffLabels(before, after, add);
  return { items, changes };
}

function codeChanges(before: Project, after: Project, other: string[]): CodeChange[] {
  const refs = new Map([...before.circuit.components, ...after.circuit.components].map((c) => [c.id, c.ref]));
  const files = (p: Project) => new Map((p.code ?? []).flatMap((u) => Object.entries(u.files).map(([name, text]) => [`${u.boardComponentId}/${name}`, { board: u.boardComponentId, name, text }] as const)));
  const a = files(before);
  const b = files(after);
  const out: CodeChange[] = [];
  for (const id of new Set([...a.keys(), ...b.keys()])) {
    const file = b.get(id) ?? a.get(id);
    const old = a.get(id)?.text ?? '';
    const now = b.get(id)?.text ?? '';
    if (!file || old === now) continue;
    const ref = refs.get(file.board) ?? '';
    if (file.name.endsWith('.ino')) out.push({ title: t('Código de {0}', { 0: ref }), lines: diffLines(old, now) });
    else if (file.name === HEX_FILE) other.push(t('Cambió el programa compilado de {0}', { 0: ref }));
  }
  if ((before.plc?.st ?? '') !== (after.plc?.st ?? '')) out.push({ title: t('Texto estructurado'), lines: diffLines(before.plc?.st ?? '', after.plc?.st ?? '') });
  return out;
}

function plcChanges(before: Project, after: Project, other: string[]): void {
  const a = before.plc;
  const b = after.plc;
  if (!a || !b) return;
  if (a.language !== b.language) other.push(t('Lenguaje del PLC: {0} → {1}', { 0: a.language.toUpperCase(), 1: b.language.toUpperCase() }));
  if (a.cycleMs !== b.cycleMs) other.push(t('Ciclo del PLC: {0} ms → {1} ms', { 0: a.cycleMs, 1: b.cycleMs }));
  if (a.process !== b.process) other.push(t('Cambió el proceso conectado al PLC'));
  const rungs = Array.from({ length: Math.max(a.rungs.length, b.rungs.length) }, (_, i) => i + 1).filter((n) => stableJson(a.rungs[n - 1] ?? null) !== stableJson(b.rungs[n - 1] ?? null));
  if (rungs.length > 0) other.push(t('Escalones de Ladder distintos: {0}', { 0: rungs.join(', ') }));
  if (stableJson([a.blocks, a.wires]) !== stableJson([b.blocks, b.wires])) other.push(t('Cambió el diagrama de bloques (FBD): de {0} a {1} bloques', { 0: a.blocks.length, 1: b.blocks.length }));
  const names = (p: typeof a) => new Map(p.variables.map((v) => [v.name, stableJson(v)]));
  const va = names(a);
  const vb = names(b);
  const vars = [...new Set([...va.keys(), ...vb.keys()])].filter((n) => va.get(n) !== vb.get(n));
  if (vars.length > 0) other.push(t('Variables distintas: {0}', { 0: vars.join(', ') }));
}

/** Todo lo que cambia entre dos versiones de un proyecto, listo para mostrarlo. */
export function diffProjects(before: Project, after: Project, resolve: Resolver): ProjectDiff {
  const { items, changes } = diffCircuits(before.circuit, after.circuit, resolve);
  const other: string[] = [];
  const code = codeChanges(before, after, other);
  plcChanges(before, after, other);
  if (stableJson(before.simulation) !== stableJson(after.simulation)) other.push(t('Cambió la configuración de la simulación'));
  if (stableJson(before.report ?? {}) !== stableJson(after.report ?? {})) other.push(t('Cambió el texto del informe'));
  return { items, changes, code, other, empty: items.size === 0 && code.length === 0 && other.length === 0 };
}
