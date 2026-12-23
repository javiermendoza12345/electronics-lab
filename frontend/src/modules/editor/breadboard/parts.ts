import { BATTERY_TYPES } from '@elab/analog';
import type { ComponentDefinition } from '@elab/component-sdk';
import { buildNetlist, pinKey } from '@elab/netlist';
import type { Circuit, ComponentInstance } from '@elab/schema';
import { t } from '../../../app/i18n';
import type { Point, Resolver } from '../../../stores/circuit/geometry';
import { displayValue } from '../export-image';
import { placeFootprint, type BodyStyle, type PlacedFootprint } from '../pcb/footprints';
import { isExternal } from '../pcb/layout';
import { LOGIC_CHIPS, type LogicChip } from './chips';

/**
 * De las piezas del esquema a las que se tienen en la mesa: cuáles se pinchan en la
 * protoboard (con todas las formas de hacerlo), cuáles quedan fuera unidas con cables (la
 * fuente, el Arduino, los módulos) y cuáles son solo de medida. Las piezas lógicas se
 * reparten en circuitos integrados reales.
 */

/** Una patilla: a qué agujero va, contado desde la primera, y su red. */
export interface Leg {
  readonly pin: string;
  readonly net: string;
  readonly dx: number;
  readonly dy: number;
}

export interface Body {
  readonly style: BodyStyle;
  /** Centro respecto a la primera patilla. */
  readonly center: Point;
  readonly axis: Point;
  /** Medidas en mm: a lo largo del eje y a lo ancho. */
  readonly length: number;
  readonly width: number;
  readonly color: string;
  /** Hacia el lado marcado: cátodo, negativo, cara plana o muesca. */
  readonly mark?: Point;
}

/** Una forma de pinchar la pieza. */
export interface Fit {
  readonly legs: readonly Leg[];
  readonly body: Body;
  /** Obligada a ir a caballo del canal central. */
  readonly straddle?: boolean;
}

export type PartKind = 'chip' | 'axial' | 'small' | 'transistor' | 'control';

export interface BoardPart {
  readonly id: string;
  readonly ref: string;
  readonly name: string;
  readonly value: string;
  readonly kind: PartKind;
  readonly fits: readonly Fit[];
  readonly def: ComponentDefinition;
  readonly inst: ComponentInstance;
  /** Piezas lógicas del esquema que hace este integrado. */
  readonly chip?: { readonly spec: LogicChip; readonly units: readonly string[]; readonly idle: readonly number[] };
}

export interface ExternalPin {
  readonly id: string;
  readonly label: string;
  readonly net: string;
}

export interface ExternalPart {
  readonly id: string;
  readonly ref: string;
  readonly name: string;
  readonly value: string;
  /** Las fuentes se conectan al final. */
  readonly role: 'supply' | 'board' | 'module';
  readonly pins: readonly ExternalPin[];
  readonly typeId: string;
}

/** Entrada lógica: un cable que se cambia de raíl para poner 1 o 0. */
export interface LevelInput {
  readonly ref: string;
  readonly net: string;
  readonly high: boolean;
}

export interface Probe {
  readonly ref: string;
  readonly name: string;
  readonly pins: readonly ExternalPin[];
}

export interface Bench {
  readonly parts: readonly BoardPart[];
  readonly externals: readonly ExternalPart[];
  readonly levels: readonly LevelInput[];
  readonly probes: readonly Probe[];
  /** Redes de los raíles. */
  readonly ground: string | undefined;
  readonly plus: readonly string[];
  readonly warnings: readonly string[];
}

const SYMBOLS = new Set(['power.ground', 'board.breadboard', 'custom.block-port']);
const METERS = new Set(['instrument.voltmeter', 'instrument.oscilloscope', 'logic.probe']);
const SUPPLIES = new Set(['power.dc-voltage', 'power.battery', 'power.solar-panel', 'power.dc-current', 'power.ac-voltage', 'instrument.function-generator', 'logic.clock']);
/** Piezas con huella de placa que en la protoboard van aparte, con cables. */
const LOOSE_STYLES = new Set<BodyStyle>(['header', 'box', 'varcap']);
const POWER_PINS = new Set(['5V', '3V3', 'VBUS']);
/** Alimentación que se crea cuando los integrados lógicos no tienen ninguna en el esquema. */
export const LOGIC_SUPPLY = 'logic-supply';
const LOGIC_NET = '+5V*';
/** Tensión de contacto que ya es peligrosa en un montaje al aire. */
const DANGER_V = 42;

const numberOf = (inst: ComponentInstance, def: ComponentDefinition, key: string): number => {
  const v = inst.props[key] ?? def.properties.find((p) => p.key === key)?.default;
  return typeof v === 'number' ? v : 0;
};

/** Tensión de una fuente continua: la de una batería, recién cargada; la de un panel, sin carga. */
function sourceVolts(inst: ComponentInstance, def: ComponentDefinition): number | undefined {
  switch (inst.typeId) {
    case 'power.dc-voltage':
      return numberOf(inst, def, 'voltage');
    case 'power.battery':
      return (BATTERY_TYPES[String(inst.props['type'])]?.curve.at(-1)?.[1] ?? 0) * numberOf(inst, def, 'cells');
    case 'power.solar-panel':
      return numberOf(inst, def, 'voc');
    default:
      return undefined;
  }
}

const at = (inst: ComponentInstance, rotation: ComponentInstance['rotation']): ComponentInstance => ({ ...inst, position: { x: 0, y: 0 }, rotation, flipped: false });
const ROTATIONS: readonly ComponentInstance['rotation'][] = [0, 90, 180, 270];

type NetOf = (pin: string) => string;

/** Agujeros mínimos que salva una pieza tumbada: su cuerpo y un poco de patilla a cada lado. */
const axialSpan = (length: number): number => Math.max(3, Math.ceil(length / 2.54 + 0.5));
const AXIAL = new Set<BodyStyle>(['resistor', 'inductor', 'diode', 'glass-diode']);
const STRETCH = new Set<BodyStyle>(['disc', 'ldr', 'led', 'electrolytic']);

function twoLegs(fp: PlacedFootprint, net: NetOf): Fit[] {
  const [a, b] = [...fp.pads.entries()];
  if (!a || !b) return [];
  const native = Math.round(Math.hypot(a[1].x - b[1].x, a[1].y - b[1].y));
  const marked = fp.mark === undefined ? undefined : (b[1].x - a[1].x) * fp.mark.x + (b[1].y - a[1].y) * fp.mark.y > 0 ? b[0] : a[0];
  const fit = (first: string, second: string, span: number, dir: Point): Fit => {
    const s = marked === undefined ? 0 : marked === second ? 1 : -1;
    return {
      legs: [
        { pin: first, net: net(first), dx: 0, dy: 0 },
        { pin: second, net: net(second), dx: dir.x * span, dy: dir.y * span },
      ],
      body: { style: fp.style, center: { x: (dir.x * span) / 2, y: (dir.y * span) / 2 }, axis: dir, length: fp.length, width: fp.width, color: fp.color, ...(s === 0 ? {} : { mark: { x: dir.x * s, y: dir.y * s } }) },
    };
  };
  const both = (span: number, dir: Point) => [fit(a[0], b[0], span, dir), fit(b[0], a[0], span, dir)];
  const across = { x: 1, y: 0 };
  if (!AXIAL.has(fp.style)) return [native, ...(STRETCH.has(fp.style) ? [native + 1] : [])].flatMap((s) => both(s, across));
  const min = axialSpan(fp.length);
  // Tumbada a lo largo de la placa o de pie sobre el canal central.
  return [...[0, 1, 2, 3, 4, 5].flatMap((k) => both(min + k, across)), ...[min, min + 1, min + 2].flatMap((s) => both(s, { x: 0, y: 1 }))];
}

/** Pulsador de cuatro patas a caballo del canal: las dos de cada columna están unidas por dentro. */
function buttonFit(fp: PlacedFootprint, net: NetOf): Fit[] {
  const fit = (l: string, r: string): Fit => ({
    legs: [
      { pin: l, net: net(l), dx: 0, dy: 0 },
      { pin: l, net: net(l), dx: 0, dy: 3 },
      { pin: r, net: net(r), dx: 2, dy: 0 },
      { pin: r, net: net(r), dx: 2, dy: 3 },
    ],
    body: { style: 'button', center: { x: 1, y: 1.5 }, axis: { x: 1, y: 0 }, length: fp.length, width: fp.width, color: fp.color },
    straddle: true,
  });
  return [fit('1', '2'), fit('2', '1')];
}

/** Interruptor deslizante de tres patas: la del medio y una de los lados; la otra queda libre. */
function slideFit(fp: PlacedFootprint, net: NetOf, id: string): Fit[] {
  const body: Body = { style: 'slide-switch', center: { x: 1, y: 0 }, axis: { x: 1, y: 0 }, length: fp.length, width: fp.width, color: fp.color };
  const free: Omit<Leg, 'dx'> = { pin: t('libre'), net: `nc:${id}`, dy: 0 };
  return [
    { legs: [{ pin: '1', net: net('1'), dx: 0, dy: 0 }, { pin: '2', net: net('2'), dx: 1, dy: 0 }, { ...free, dx: 2 }], body },
    { legs: [{ ...free, dx: 0 }, { pin: '2', net: net('2'), dx: 1, dy: 0 }, { pin: '1', net: net('1'), dx: 2, dy: 0 }], body },
  ];
}

/** Piezas de tres o más patillas: su huella girada, nunca en espejo. */
function rigidFits(inst: ComponentInstance, def: ComponentDefinition, net: NetOf): Fit[] {
  const out: Fit[] = [];
  for (const rotation of ROTATIONS) {
    const fp = placeFootprint(at(inst, rotation), def);
    const holes = [...[...fp.pads.entries()].map(([pin, p]) => ({ pin, net: net(pin), p })), ...fp.free.map((f) => ({ pin: f.label, net: `nc:${inst.id}:${f.label}`, p: f.at }))];
    const rows = new Set(holes.map((h) => h.p.y));
    // Los chips se ponen con la muesca a la izquierda; el display, derecho.
    const dual = fp.style === 'dip' || fp.style === 'seven-segment';
    if (rows.size !== (dual ? 2 : 1) || (dual && (fp.mark ? fp.mark.x > -0.5 : rotation !== 0))) continue;
    const x0 = Math.min(...holes.map((h) => h.p.x));
    const y0 = Math.min(...holes.map((h) => h.p.y));
    out.push({
      legs: holes.map((h) => ({ pin: h.pin, net: h.net, dx: h.p.x - x0, dy: h.p.y - y0 })),
      body: { style: fp.style, center: { x: fp.center.x - x0, y: fp.center.y - y0 }, axis: fp.axis, length: fp.length, width: fp.width, color: fp.color, ...(fp.mark ? { mark: fp.mark } : {}) },
    });
  }
  return out;
}

/** Un DIP de n patillas con la 1 abajo a la izquierda y la numeración en sentido antihorario. */
export function dipFit(pins: number, legOf: (n: number) => { readonly pin: string; readonly net: string }): Fit {
  const side = pins / 2;
  const legs = Array.from({ length: pins }, (_, i): Leg => ({ ...legOf(i + 1), dx: i < side ? i : pins - 1 - i, dy: i < side ? 3 : 0 }));
  return { legs, body: { style: 'dip', center: { x: (side - 1) / 2, y: 1.5 }, axis: { x: 1, y: 0 }, length: side * 2.54 - 0.4, width: 6.4, color: '#111827', mark: { x: -1, y: 0 } } };
}

const KINDS: Partial<Record<BodyStyle, PartKind>> = {
  resistor: 'axial', diode: 'axial', 'glass-diode': 'axial', inductor: 'axial',
  dip: 'chip', 'seven-segment': 'chip', to92: 'transistor', to220: 'transistor',
  button: 'control', pot: 'control', 'slide-switch': 'control', buzzer: 'control',
};

function fitsOf(inst: ComponentInstance, def: ComponentDefinition, fp: PlacedFootprint, net: NetOf): Fit[] {
  if (fp.style === 'button') return buttonFit(fp, net);
  if (fp.style === 'slide-switch') return slideFit(fp, net, inst.id);
  if (fp.pads.size === 2 && fp.free.length === 0) return twoLegs(fp, net);
  return rigidFits(inst, def, net);
}

const byRef = (a: { readonly ref: string }, b: { readonly ref: string }) => a.ref.localeCompare(b.ref, undefined, { numeric: true });

/** Reparte las piezas lógicas en integrados y une sus unidades a las redes. */
function logicChips(items: readonly { readonly inst: ComponentInstance; readonly def: ComponentDefinition }[], netOf: (inst: ComponentInstance, pin: string) => string, isolated: (net: string) => boolean, vcc: string, gnd: string, taken: ReadonlySet<string>): BoardPart[] {
  const groups = new Map<string, (typeof items)[number][]>();
  for (const it of [...items].sort((a, b) => byRef(a.inst, b.inst))) {
    const name = LOGIC_CHIPS[it.inst.typeId]?.name ?? '';
    groups.set(name, [...(groups.get(name) ?? []), it]);
  }
  const out: BoardPart[] = [];
  let n = 0;
  const newRef = (): string => {
    let ref: string;
    do ref = `IC${++n}`;
    while (taken.has(ref));
    return ref;
  };
  for (const list of groups.values()) {
    const perChip = LOGIC_CHIPS[list[0]?.inst.typeId ?? '']?.units.length ?? 1;
    for (let i = 0; i < list.length; i += perChip) {
      const mine = list.slice(i, i + perChip);
      const first = mine[0];
      const spec = first && LOGIC_CHIPS[first.inst.typeId];
      if (!first || !spec) continue;
      const id = `chip:${first.inst.id}`;
      const legs = new Map<number, { pin: string; net: string }>([
        [spec.vcc, { pin: 'VCC', net: vcc }],
        [spec.gnd, { pin: 'GND', net: gnd }],
      ]);
      mine.forEach(({ inst, def }, k) => {
        const chip = LOGIC_CHIPS[inst.typeId] ?? spec;
        for (const [pin, numbers] of Object.entries(chip.units[k] ?? {})) {
          const net = netOf(inst, pin);
          const input = def.pins.find((p) => p.id === pin)?.kind === 'digital-in';
          // Una entrada CMOS al aire capta ruido: la que no se usa va a su nivel de reposo.
          const real = input && isolated(net) ? (chip.pullUp?.includes(pin) ? vcc : gnd) : net;
          for (const num of numbers) legs.set(num, { pin: `${inst.ref}.${pin}`, net: real });
        }
        for (const num of chip.tied?.[k] ?? []) legs.set(num, { pin: String(num), net: gnd });
      });
      const idle = spec.units.slice(mine.length).flatMap((u, k) => [
        ...Object.entries(u).filter(([pin]) => first.def.pins.find((p) => p.id === pin)?.kind === 'digital-in').flatMap(([, nums]) => nums),
        ...(spec.tied?.[mine.length + k] ?? []),
      ]);
      out.push({
        id,
        ref: newRef(),
        name: spec.name,
        value: mine.map((m) => m.inst.ref).join(', '),
        kind: 'chip',
        fits: [dipFit(spec.pins, (num) => legs.get(num) ?? { pin: String(num), net: `nc:${id}:${num}` })],
        def: first.def,
        inst: first.inst,
        chip: { spec, units: mine.map((m) => m.inst.ref), idle: idle.sort((a, b) => a - b) },
      });
    }
  }
  return out;
}

export function bench(circuit: Circuit, resolve: Resolver): Bench {
  const netlist = buildNetlist(circuit, { resolve });
  const defOf = (inst: ComponentInstance): ComponentDefinition | undefined => resolve(inst.typeId);
  const byId = new Map(netlist.components.map((c) => [c.id, c]));
  const netOf = (inst: ComponentInstance, pin: string): string => netlist.netOfPin.get(pinKey(inst.id, pin)) ?? `nc:${inst.id}:${pin}`;
  /** Pines de piezas de verdad de cada red (los símbolos y los medidores no cuentan). */
  const count = new Map<string, number>();
  for (const net of netlist.nets) {
    const real = net.pins.filter((p) => {
      const type = byId.get(p.componentId)?.typeId ?? '';
      return !SYMBOLS.has(type) && !METERS.has(type);
    });
    count.set(net.id, real.length);
  }
  const isolated = (net: string): boolean => (netlist.nets.find((n) => n.id === net)?.pins.length ?? 0) <= 1 && net !== '0';
  const items = netlist.components.flatMap((inst) => {
    const def = defOf(inst);
    return def && !SYMBOLS.has(inst.typeId) ? [{ inst, def }] : [];
  });
  const warnings: string[] = [];

  // Raíles: la tierra a los «−» y las tensiones más usadas a los «+».
  const sources = items.filter((i) => sourceVolts(i.inst, i.def) !== undefined);
  const logic = items.filter((i) => LOGIC_CHIPS[i.inst.typeId]);
  const levelItems = items.filter((i) => i.inst.typeId === 'logic.input');
  const firstSource = sources[0];
  const ground = (count.get('0') ?? 0) > 0 ? '0' : firstSource ? netOf(firstSource.inst, '-') : logic.length > 0 || levelItems.length > 0 ? '0' : undefined;
  const volts = new Map<string, number>();
  for (const { inst, def } of sources) {
    const v = sourceVolts(inst, def) ?? 0;
    if (netOf(inst, '-') === ground && v > 0) volts.set(netOf(inst, '+'), v);
  }
  for (const { inst, def } of items) {
    if (def.category !== 'board') continue;
    for (const p of def.pins) {
      const net = netOf(inst, p.id);
      if (POWER_PINS.has(p.id) && !isolated(net) && net !== ground && !volts.has(net)) volts.set(net, p.id === '3V3' ? 3.3 : 5);
    }
  }
  for (const { inst, def } of items) {
    const out = netOf(inst, 'OUT');
    if (def.typeId.startsWith('power.regulator-') && !isolated(out) && !volts.has(out)) volts.set(out, def.typeId.endsWith('7805') ? 5 : 0);
  }
  const plus = [...volts.keys()].sort((a, b) => (count.get(b) ?? 0) - (count.get(a) ?? 0));
  const externals: ExternalPart[] = [];
  let vcc = plus.find((n) => Math.abs((volts.get(n) ?? 0) - 5) <= 0.5);
  if (vcc === undefined && (logic.length > 0 || levelItems.length > 0)) {
    vcc = LOGIC_NET;
    plus.unshift(vcc);
    externals.push({ id: LOGIC_SUPPLY, ref: t('Fuente'), name: t('Fuente de 5 V para los integrados'), value: '5 V', role: 'supply', typeId: 'power.dc-voltage', pins: [{ id: '+', label: '+', net: vcc }, { id: '-', label: '−', net: ground ?? '0' }] });
  }

  // Los niveles lógicos y los integrados toman su tensión del primer raíl +.
  if (vcc !== undefined && (logic.length > 0 || levelItems.length > 0)) plus.splice(0, plus.length, vcc, ...plus.filter((n) => n !== vcc));

  const parts: BoardPart[] = logic.length > 0 ? logicChips(logic, netOf, isolated, vcc ?? LOGIC_NET, ground ?? '0', new Set(items.map((i) => i.inst.ref))) : [];
  const probes: Probe[] = [];
  const levels: LevelInput[] = [];
  const wired = new Set(circuit.wires.flatMap((w) => [w.from, w.to]).flatMap((e) => ('componentId' in e ? [pinKey(e.componentId, e.pinId)] : [])));

  for (const { inst, def } of items) {
    if (LOGIC_CHIPS[inst.typeId]) continue;
    const value = displayValue(def, inst) ?? '';
    const pins = def.pins.map((p): ExternalPin & { readonly ground: boolean } => ({ id: p.id, label: p.label, net: netOf(inst, p.id), ground: p.ground === true })).filter((p) => !isolated(p.net));
    const voltmeter = inst.typeId === 'instrument.multimeter' && value.startsWith('V');
    if (METERS.has(inst.typeId) || voltmeter) {
      if (pins.length > 0) probes.push({ ref: inst.ref, name: def.name, pins });
      continue;
    }
    if (inst.typeId === 'logic.input') {
      if (pins[0]) levels.push({ ref: inst.ref, net: pins[0].net, high: String(inst.props['value'] ?? '0') === '1' });
      continue;
    }
    const fp = placeFootprint(at(inst, 0), def);
    const fits = isExternal(inst.typeId) || fp.generic || LOOSE_STYLES.has(fp.style) ? [] : fitsOf(inst, def, fp, (pin) => netOf(inst, pin));
    if (fits.length > 0) {
      parts.push({ id: inst.id, ref: inst.ref, name: def.name, value, kind: KINDS[fp.style] ?? 'small', fits, def, inst });
      if (inst.typeId === 'analog.opamp' && (isolated(netOf(inst, 'V+')) || isolated(netOf(inst, 'V-')))) warnings.push(t('{0} no tiene alimentación en el esquema: el simulador lo tolera, pero el chip de verdad necesita V+ (patilla 7) y V− (patilla 4).', { 0: inst.ref }));
      continue;
    }
    // Todas las tierras de una placa son la misma: con un cable basta.
    const grounds = pins.filter((p) => p.ground);
    const keep = grounds.find((p) => wired.has(pinKey(inst.id, p.id))) ?? grounds[0];
    const used: ExternalPin[] = pins.filter((p) => !p.ground || (p === keep && (count.get(p.net) ?? 0) > grounds.length)).map(({ id, label, net }) => ({ id, label, net }));
    if (inst.typeId === 'logic.clock') used.push({ id: 'GND', label: 'GND', net: ground ?? '0' });
    if (used.length === 0) continue;
    externals.push({ id: inst.id, ref: inst.ref, name: def.name, value, role: SUPPLIES.has(inst.typeId) ? 'supply' : def.category === 'board' ? 'board' : 'module', pins: used, typeId: inst.typeId });
    if (inst.typeId === 'logic.hex-display') warnings.push(t('{0}: el visualizador hexadecimal del simulador no es una pieza corriente; usa un módulo que lo haga o cuatro LED con su resistencia.', { 0: inst.ref }));
    const peak = inst.typeId === 'power.ac-voltage' ? Math.abs(numberOf(inst, def, 'amplitude')) + Math.abs(numberOf(inst, def, 'offset')) : Math.abs(sourceVolts(inst, def) ?? 0);
    if (peak > DANGER_V) warnings.unshift(t('Peligro: {0} da {1} V. No montes esa parte en una protoboard ni la toques con tensión; usa un transformador o una fuente de baja tensión ya hecha.', { 0: inst.ref, 1: Math.round(peak) }));
  }
  if (logic.some((i) => i.inst.typeId === 'logic.counter-4bit' && !isolated(netOf(i.inst, 'CO')))) warnings.push(t('El CD4520 no tiene salida de acarreo (CO): para encadenar contadores une Q3 a la entrada EN del siguiente y su CLK a tierra.'));
  if (logic.some((i) => i.inst.typeId === 'logic.sr-latch')) warnings.push(t('El biestable SR se hace con medio CD4013: con S y R a 1 a la vez sus dos salidas quedan a 1, no a 0 como en el simulador.'));
  if (items.some((i) => i.inst.typeId.endsWith('m-antenna'))) warnings.push(t('Es un circuito de radio: la protoboard añade unos picofaradios entre columnas y puede desafinarlo. Deja los cables cortos y reajusta la sintonía.'));
  return { parts: parts.sort(byRef), externals, levels, probes, ground, plus: plus.slice(0, 2), warnings };
}
