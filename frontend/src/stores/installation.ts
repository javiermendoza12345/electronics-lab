import { GROUND, HOLD_FACTOR, indicatorValue, steadyAverage, tripSeconds, type AnalogCircuit, type AnalogResult, type Indicator, type TripCause } from '@elab/analog';
import { TOUCH_VOLTS, type DeviceState } from '@elab/arduino';
import { formatEngineering } from '@elab/component-sdk';
import { pinKey, type Netlist } from '@elab/netlist';
import type { ComponentInstance } from '@elab/schema';
import type { LiveFrame } from './editor-store';
import { t } from '../app/i18n';

/** Lo que el editor sabe de las instalaciones eléctricas: mandos, estado, colores de los cables y avisos. */

// ───────────────────────── Mandos ─────────────────────────

/** Piezas que se quedan como se las deja; el valor es el rótulo de su posición accionada. */
export const TOGGLES: Readonly<Record<string, string>> = {
  'wiring.switch-1way': t('encendido'),
  'wiring.switch-3way': t('palanca arriba'),
  'wiring.switch-4way': t('cruzado'),
  'wiring.breaker-1p': t('cerrado'),
  'wiring.breaker-2p': t('cerrado'),
  'wiring.breaker-3p': t('cerrado'),
  'wiring.rcd': t('cerrado'),
  'wiring.outlet': t('enchufado'),
  'wiring.appliance': t('encendido'),
};
/** Botones que solo actúan mientras se pulsan. */
export const MOMENTARY: ReadonlySet<string> = new Set(['wiring.push-button', 'wiring.overload']);

// ───────────────────────── Estado ─────────────────────────

const MAINS: ReadonlySet<Indicator['kind']> = new Set(['load', 'motor3', 'contactor']);
/** Potencia por debajo de la que algo se da por apagado, y por encima de la que se quemaría. */
const OFF_LEVEL = 0.01;
const BURN_LEVEL = 1.5;
/** Vueltas por minuto con las que un motor ya se considera en marcha. */
const TURNING_RPM = 20;

/** Estado de una carga, un motor trifásico o un contactor; null si la pieza es otra cosa. */
export function mainsState(typeId: string, value: number): string | null {
  switch (typeId) {
    case 'wiring.lamp':
    case 'wiring.pilot-light':
    case 'wiring.outlet':
    case 'wiring.appliance': {
      if (value < OFF_LEVEL) return t('apagado');
      const percent = Math.round(value * 100);
      return value > BURN_LEVEL ? t('¡sobretensión! {0} % de su potencia', { 0: percent }) : t('encendido {0} %', { 0: percent });
    }
    case 'wiring.motor-3ph':
      if (Math.abs(value) < TURNING_RPM) return t('parado');
      return value > 0 ? t('{0} rpm ↻', { 0: Math.round(value) }) : t('{0} rpm ↺', { 0: Math.round(-value) });
    case 'wiring.contactor':
      return value > 0.5 ? t('cerrado') : t('abierto');
    default:
      return null;
  }
}

export const TRIP_TEXT: Readonly<Record<TripCause, string>> = {
  overload: t('disparado por sobrecarga'),
  short: t('disparado por cortocircuito'),
  leak: t('disparado por fuga a tierra'),
};

/** Estado de una protección, o null si la pieza no lo es. */
export function protectionState(device: DeviceState | undefined): string | null {
  const p = device?.protection;
  if (!p) return null;
  if (p.trip) return TRIP_TEXT[p.trip];
  if (device.closed === false) return t('abierto');
  return p.heat > 0.05 ? t('cerrado · calor {0} %', { 0: Math.round(p.heat * 100) }) : t('cerrado');
}

/** Texto bajo cada pieza de la instalación mientras corre: rpm, brillo, disparo. */
export function liveReadings(components: readonly ComponentInstance[], frame: Pick<LiveFrame, 'indicators' | 'devices'>): Map<string, string> {
  const out = new Map<string, string>();
  for (const c of components) {
    if (!c.typeId.startsWith('wiring.')) continue;
    const trip = frame.devices[c.id]?.protection?.trip;
    const value = frame.indicators[c.id];
    const chassis = frame.devices[c.id]?.chassisVolts;
    const text = chassis !== undefined ? t('¡carcasa a {0}!', { 0: formatEngineering(chassis, 'V', 3) }) : trip ? TRIP_TEXT[trip] : value === undefined ? null : mainsState(c.typeId, value);
    if (text !== null) out.set(c.id, text);
  }
  return out;
}

/**
 * Estado de cada carga de alterna al final de un transitorio: la potencia media de la segunda
 * mitad y la velocidad o la posición del último instante. Vacío en los demás análisis.
 */
export function transientMains(circuit: AnalogCircuit, result: AnalogResult): Map<string, number> {
  const out = new Map<string, number>();
  const { axis } = result;
  if (result.analysis !== 'tran' || !axis) return out;
  const at = (net: string, i: number): number => (net === GROUND ? 0 : (result.voltages[net]?.[i] ?? 0));
  for (const ind of circuit.indicators ?? []) {
    if (!MAINS.has(ind.kind)) continue;
    const value = (i: number): number => indicatorValue(ind, at(ind.plus, i) - at(ind.minus, i));
    out.set(ind.componentId, ind.kind === 'load' ? steadyAverage(value, axis) : value(axis.length - 1));
  }
  return out;
}

// ───────────────────────── Redes de la instalación ─────────────────────────

/** Pines entre los que un conductor sigue siendo el mismo: protecciones, contactores y amperímetros. */
const THROUGH: Readonly<Record<string, readonly (readonly [string, string])[]>> = {
  'wiring.breaker-1p': [['1', '2']],
  'wiring.breaker-2p': [['1', '2'], ['3', '4']],
  'wiring.breaker-3p': [['1', '2'], ['3', '4'], ['5', '6']],
  'wiring.rcd': [['L', 'L2'], ['N', 'N2']],
  'wiring.contactor': [['1', '2'], ['3', '4'], ['5', '6']],
  'wiring.overload': [['1', '2'], ['3', '4'], ['5', '6']],
  'instrument.ammeter': [['+', '-']],
};

export type Conductor = 'phase1' | 'phase2' | 'phase3' | 'neutral' | 'earth';
const SERVICE_PINS: Readonly<Record<string, Conductor>> = { L: 'phase1', L1: 'phase1', L2: 'phase2', L3: 'phase3', N: 'neutral', PE: 'earth' };
const isService = (typeId: string): boolean => typeId.startsWith('wiring.service-');

/** Qué conductor es cada red de una instalación, siguiéndolo desde la acometida. */
export function conductors(components: readonly ComponentInstance[], netlist: Netlist): Map<string, Conductor> {
  const out = new Map<string, Conductor>();
  const services = components.filter((c) => isService(c.typeId));
  if (services.length === 0) return out;
  const net = (c: ComponentInstance, pin: string): string | undefined => netlist.netOfPin.get(pinKey(c.id, pin));
  const links = components.flatMap((c) => {
    const ammeter = c.typeId === 'instrument.ammeter' || (c.typeId === 'instrument.multimeter' && String(c.props['mode'] ?? '').startsWith('A'));
    return (THROUGH[ammeter ? 'instrument.ammeter' : c.typeId] ?? []).flatMap(([a, b]) => {
      const [from, to] = [net(c, a), net(c, b)];
      return from === undefined || to === undefined ? [] : [{ from, to, ammeter }];
    });
  });
  // Se avanza desde todos los conductores a la vez: donde se juntan dos (un inversor de giro
  // cruza dos fases) cada red queda con el que tiene más cerca.
  const spread = (through: readonly { readonly from: string; readonly to: string }[]): boolean => {
    const known = new Map(out);
    for (const { from, to } of through) {
      for (const [a, b] of [[from, to], [to, from]] as const) {
        const kind = known.get(a);
        if (kind && !out.has(b)) out.set(b, kind);
      }
    }
    return out.size > known.size;
  };
  for (const pin of ['PE', 'N', 'L', 'L1', 'L2', 'L3']) {
    const kind = SERVICE_PINS[pin];
    for (const s of services) {
      const id = net(s, pin);
      if (id !== undefined && kind && !out.has(id)) out.set(id, kind);
    }
  }
  // Un amperímetro es un trozo de cable: no aleja nada.
  const [ammeters, contacts] = [links.filter((l) => l.ammeter), links.filter((l) => !l.ammeter)];
  let growing = true;
  while (growing) {
    while (spread(ammeters));
    growing = spread(contacts);
  }
  return out;
}

/** Colores de la NOM-001-SEDE para neutro (gris) y tierra (verde); las fases, los de costumbre. */
export const CONDUCTOR_COLOR: Readonly<Record<Conductor, string>> = { phase1: '#1f2937', phase2: '#dc2626', phase3: '#2563eb', neutral: '#9ca3af', earth: '#16a34a' };

/** Errores de cableado peligrosos que la simulación no enseña porque todo «funciona». */
export interface WiringMistake {
  readonly kind: 'switched-neutral' | 'no-earth';
  readonly componentId: string;
}

const EARTHED: ReadonlySet<string> = new Set(['wiring.outlet', 'wiring.appliance', 'wiring.motor-3ph']);
const CUTS_PHASE: Readonly<Record<string, readonly string[]>> = { 'wiring.switch-1way': ['1', '2'], 'wiring.switch-3way': ['COM', '1', '2'], 'wiring.switch-4way': ['A1', 'A2', 'B1', 'B2'], 'wiring.breaker-1p': ['1', '2'] };

export function wiringMistakes(components: readonly ComponentInstance[], netlist: Netlist): WiringMistake[] {
  const kinds = conductors(components, netlist);
  if (kinds.size === 0) return [];
  const kindAt = (c: ComponentInstance, pin: string): Conductor | undefined => kinds.get(netlist.netOfPin.get(pinKey(c.id, pin)) ?? '');
  return components.flatMap((c): WiringMistake[] => {
    if (CUTS_PHASE[c.typeId]?.some((pin) => kindAt(c, pin) === 'neutral')) return [{ kind: 'switched-neutral', componentId: c.id }];
    if (EARTHED.has(c.typeId) && kindAt(c, 'PE') !== 'earth') return [{ kind: 'no-earth', componentId: c.id }];
    return [];
  });
}

// ───────────────────────── Avisos de un transitorio ─────────────────────────

export interface MainsWarning {
  readonly kind: 'overvoltage' | 'live-chassis' | 'overload';
  readonly componentId: string;
  readonly detail: string;
}

export function mainsWarnings(circuit: AnalogCircuit, result: AnalogResult): MainsWarning[] {
  const { axis } = result;
  if (result.analysis !== 'tran' || !axis) return [];
  const at = (net: string, i: number): number => (net === GROUND ? 0 : (result.voltages[net]?.[i] ?? 0));
  const rms = (f: (i: number) => number): number => Math.sqrt(steadyAverage((i) => f(i) ** 2, axis));
  const out: MainsWarning[] = [];
  const levels = transientMains(circuit, result);
  for (const ind of circuit.indicators ?? []) {
    const level = levels.get(ind.componentId) ?? 0;
    if (ind.kind !== 'load' || level <= BURN_LEVEL) continue;
    out.push({ kind: 'overvoltage', componentId: ind.componentId, detail: t('Es de {0} y recibe {1}. Conéctalo entre una fase y el neutro, o usa uno de la tensión que tienes.', { 0: formatEngineering(ind.volts, 'V', 3), 1: formatEngineering(ind.volts * Math.sqrt(level), 'V', 3) }) });
  }
  for (const { componentId, net } of circuit.chassis ?? []) {
    const volts = rms((i) => at(net, i));
    if (volts > TOUCH_VOLTS) out.push({ kind: 'live-chassis', componentId, detail: t('Está a {0} y daría toque al tocarla. Une su terminal de tierra a la tierra física: así dispararía el termomagnético.', { 0: formatEngineering(volts, 'V', 3) }) });
  }
  for (const p of circuit.protections ?? []) {
    if (p.kind === 'residual' || !p.closed) continue;
    const amps = Math.max(...p.poles.map((pole) => rms((i) => (at(pole.a, i) - at(pole.b, i)) / pole.ohms)));
    if (amps <= p.rating * HOLD_FACTOR) continue;
    out.push({ kind: 'overload', componentId: p.componentId, detail: t('Le pasan {0} y es de {1}: se dispararía en unos {2}. Reparte las cargas en más circuitos; no pongas uno mayor sin cambiar también el cable.', { 0: formatEngineering(amps, 'A', 3), 1: formatEngineering(p.rating, 'A', 3), 2: formatEngineering(tripSeconds(p, amps), 's', 2) }) });
  }
  return out;
}
