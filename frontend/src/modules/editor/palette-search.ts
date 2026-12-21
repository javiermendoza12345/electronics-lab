import { formatEngineering, parseEngineering, type ComponentDefinition } from '@elab/component-sdk';
import type { Circuit } from '@elab/schema';
import { displayValue } from './export-image';

/**
 * Búsqueda de la paleta de comandos (Ctrl+K): piezas colocadas en el circuito (por
 * referencia, nombre o valor), piezas de la biblioteca para colocar y comandos del editor.
 * Es puro para poder probarlo sin la interfaz.
 */

export type PaletteGroup = 'circuit' | 'library' | 'command';

export interface PaletteItem {
  readonly id: string;
  readonly group: PaletteGroup;
  readonly title: string;
  readonly subtitle?: string;
  /** Texto adicional por el que se puede encontrar (no se muestra). */
  readonly keywords?: string;
  /** Valores numéricos de la pieza (10 kΩ = 10000) para buscar «10k» o «4,7u». */
  readonly values?: readonly number[];
  readonly shortcut?: string;
  readonly disabled?: boolean;
  readonly run: () => void;
}

export const GROUP_LABELS: Readonly<Record<PaletteGroup, string>> = {
  circuit: 'En el circuito',
  library: 'Añadir pieza',
  command: 'Comandos',
};

export const normalize = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[Ωω]/g, '')
    .toLowerCase()
    .trim();

/** Unidades que se pueden escribir tras un valor y no cambian el número buscado. */
const UNIT = /(ohms?|ohmios?|hz|[fhvaw])$/i;

/** Número que representa la búsqueda («10k», «4,7 µF», «100nF»), o null si no es un valor. */
export function queryValue(query: string): number | null {
  const q = query.trim().replace(/[Ωω]/g, '').replace(/\s+/g, '');
  if (!/^[+-]?[\d.,]/.test(q)) return null;
  const direct = parseEngineering(q);
  if (direct !== null) return direct;
  const stripped = q.replace(UNIT, '');
  return stripped === q ? null : parseEngineering(stripped);
}

const sameValue = (a: number, b: number): boolean => (a === 0 ? b === 0 : Math.abs(a - b) <= Math.abs(a) * 1e-3);

/** Puntuación de un elemento para la búsqueda; 0 = no coincide. */
export function score(item: PaletteItem, query: string): number {
  const q = normalize(query);
  if (q === '') return 1;
  const title = normalize(item.title);
  const value = queryValue(query);
  if (value !== null && item.values?.some((v) => sameValue(v, value))) return 90;
  if (title === q) return 100;
  if (title.startsWith(q)) return 80;
  const hay = normalize(`${item.title} ${item.subtitle ?? ''} ${item.keywords ?? ''}`);
  const words = q.split(/\s+/);
  if (!words.every((w) => hay.includes(w))) return 0;
  // Coincidencia al principio de una palabra vale más que en medio.
  const atWord = words.every((w) => new RegExp(String.raw`(^|[\s·.(/-])` + escapeRegExp(w)).test(hay));
  if (title.includes(q)) return 60;
  return atWord ? 40 : 20;
}

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);

/** Elementos que coinciden, de mejor a peor; a igual puntuación, por grupo y orden original. */
export function searchPalette(items: readonly PaletteItem[], query: string, limit = 60): PaletteItem[] {
  const order: Record<PaletteGroup, number> = query.trim() === '' ? { command: 0, circuit: 1, library: 2 } : { circuit: 0, command: 1, library: 2 };
  return items
    .map((item, i) => ({ item, i, s: score(item, query) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || order[a.item.group] - order[b.item.group] || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.item);
}

/** Una entrada por cada pieza y etiqueta del circuito; `onPick` la selecciona y la enseña. */
export function circuitItems(
  circuit: Circuit,
  resolve: (typeId: string) => ComponentDefinition | undefined,
  onPick: (target: { readonly componentId: string } | { readonly labelId: string }) => void,
): PaletteItem[] {
  const parts = circuit.components.map((inst): PaletteItem => {
    const def = resolve(inst.typeId);
    const value = def ? displayValue(def, inst) : undefined;
    const values: number[] = [];
    const words: string[] = [inst.typeId];
    for (const prop of def?.properties ?? []) {
      const v = inst.props[prop.key] ?? prop.default;
      if (typeof v === 'number') {
        values.push(v);
        if (prop.type === 'number') words.push(formatEngineering(v, prop.unit ?? '').replace(/\s/g, ''));
      } else if (typeof v === 'string') words.push(v);
    }
    return {
      id: `c:${inst.id}`,
      group: 'circuit',
      title: inst.ref,
      subtitle: [def?.name ?? `${inst.typeId} (no disponible)`, value].filter(Boolean).join(' · '),
      keywords: words.join(' '),
      values,
      run: () => onPick({ componentId: inst.id }),
    };
  });
  const labels = circuit.labels.map(
    (l): PaletteItem => ({ id: `l:${l.id}`, group: 'circuit', title: l.name, subtitle: 'Etiqueta de red', keywords: 'red net', run: () => onPick({ labelId: l.id }) }),
  );
  return [...parts, ...labels];
}

/** Una entrada por cada tipo de la biblioteca: elegirla activa la herramienta de colocar. */
export function libraryItems(defs: readonly ComponentDefinition[], categoryLabel: (def: ComponentDefinition) => string, onPlace: (typeId: string) => void): PaletteItem[] {
  return defs.map((def) => ({
    id: `t:${def.typeId}`,
    group: 'library',
    title: def.name,
    subtitle: categoryLabel(def),
    keywords: `${def.typeId} ${def.refPrefix} ${def.docs.description}`,
    run: () => onPlace(def.typeId),
  }));
}
