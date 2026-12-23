import { BATTERY_TYPES, averageVoltage, batteryPack, dissipatedPower, runtimeHours, supplyReadings, type AnalogCircuit, type AnalogResult, type BatteryPack, type BatteryState, type Supply } from '@elab/analog';
import { BOARDS } from '@elab/arduino';
import type { ComponentInstance } from '@elab/schema';
import { t } from '../app/i18n';
import type { LiveFrame } from './editor-store';

/** Lo que entrega una alimentación del circuito (media). */
export interface SupplyRow {
  readonly key: string;
  readonly componentId: string;
  readonly ref: string;
  /** Salida de una placa («5V», «Pines») o lo que gasta ella misma; vacío en una fuente. */
  readonly output: string;
  readonly kind: Supply['kind'];
  readonly volts: number;
  /** Negativa si la recibe: una batería que se carga. */
  readonly amps: number;
  readonly watts: number;
  /** Valor típico de la hoja de datos, no medido en el circuito. */
  readonly typical: boolean;
  readonly battery?: { readonly state: BatteryState; readonly charge: number };
}

/** Lo que gasta una pieza en calor (W). */
export interface LoadRow {
  readonly componentId: string;
  readonly ref: string;
  readonly watts: number;
}

export interface Consumption {
  readonly supplies: readonly SupplyRow[];
  /** Piezas que gastan, de más a menos; vacío en tiempo real. */
  readonly loads: readonly LoadRow[];
  /** Potencia total que entregan las fuentes (W). */
  readonly watts: number;
}

/** Tensión del USB, de donde sale lo que gasta la propia placa. */
const USB_VOLTS = 5;
/** Salida de una placa que no alimenta nada: no merece una fila. */
const NOTHING = 1e-7;

function boardRows(circuit: AnalogCircuit, refOf: (id: string) => string): SupplyRow[] {
  return (circuit.mcus ?? []).flatMap((m): SupplyRow[] => {
    const amps = BOARDS[m.board]?.idleAmps;
    if (amps === undefined) return [];
    return [{ key: `${m.componentId}:own`, componentId: m.componentId, ref: refOf(m.componentId), output: t('La propia placa'), kind: 'board', volts: USB_VOLTS, amps, watts: amps * USB_VOLTS, typical: true }];
  });
}

const total = (rows: readonly SupplyRow[]): number => rows.reduce((sum, r) => sum + Math.max(0, r.watts), 0);
const idle = (r: SupplyRow): boolean => r.kind === 'board' && Math.abs(r.amps) < NOTHING;
const refsOf = (components: readonly ComponentInstance[]) => {
  const refs = new Map(components.map((c) => [c.id, c.ref]));
  return (id: string): string => refs.get(id) ?? id;
};

/** Consumo medido en un punto de operación o en la segunda mitad de un transitorio. */
export function circuitConsumption(components: readonly ComponentInstance[], circuit: AnalogCircuit, result: AnalogResult): Consumption {
  const refOf = refsOf(components);
  const readings = supplyReadings(circuit, result);
  if (readings.length === 0) return { supplies: [], loads: [], watts: 0 };
  const supplies = [
    ...readings.map(({ supply: s, volts, amps, watts, charge }): SupplyRow => ({
      key: s.element,
      componentId: s.componentId,
      ref: refOf(s.componentId),
      output: s.pin ?? '',
      kind: s.kind,
      volts,
      amps,
      watts,
      typical: false,
      ...(s.battery && charge !== undefined ? { battery: { state: s.battery, charge } } : {}),
    })),
    ...boardRows(circuit, refOf),
  ].filter((r) => !idle(r));
  const sources = new Set(readings.map((r) => r.supply.componentId));
  const power = dissipatedPower(circuit, result, new Set(components.map((c) => c.id).filter((id) => !sources.has(id))));
  const loads = [...power].map(([componentId, watts]) => ({ componentId, ref: refOf(componentId), watts })).filter((l) => l.watts > 1e-9);
  return { supplies, loads: loads.sort((a, b) => b.watts - a.watts), watts: total(supplies) };
}

/** Consumo en tiempo real: la potencia es la media desde que se pulsó Ejecutar. */
export function liveConsumption(components: readonly ComponentInstance[], frame: Pick<LiveFrame, 'circuit' | 'supplies' | 'time'>): Consumption {
  const refOf = refsOf(components);
  const known = frame.circuit.supplies ?? [];
  const supplies = [
    ...frame.supplies.map((s, i): SupplyRow => {
      const supply = known[i];
      const watts = frame.time > 0 ? s.joules / frame.time : s.watts;
      return {
        key: `${s.componentId}:${s.pin ?? ''}`,
        componentId: s.componentId,
        ref: refOf(s.componentId),
        output: s.pin === 'pins' ? t('Pines') : (s.pin ?? ''),
        kind: supply?.kind ?? 'board',
        // De una alterna solo se mide la potencia: su tensión y su corriente medias son casi cero.
        volts: supply?.kind === 'ac' ? Number.NaN : s.volts,
        amps: supply?.kind === 'ac' ? Number.NaN : Math.abs(s.volts) > 1e-3 ? watts / s.volts : s.amps,
        watts,
        typical: false,
        ...(supply?.battery && s.charge !== undefined ? { battery: { state: supply.battery, charge: s.charge } } : {}),
      };
    }),
    ...boardRows(frame.circuit, refOf),
  ].filter((r) => !idle(r));
  return { supplies, loads: [], watts: total(supplies) };
}

// ───────────────────────── Autonomía ─────────────────────────

/** Batería con la que se quiere alimentar el circuito y horas de uso al día. */
export interface BatteryChoice {
  readonly type: string;
  /** Pilas en serie; 0 = las que hagan falta para la tensión del circuito. */
  readonly cells: number;
  /** Capacidad (mAh); 0 = la típica. */
  readonly capacity: number;
  readonly hoursPerDay: number;
}

export const DEFAULT_CHOICE: BatteryChoice = { type: 'AA alcalina (1,5 V)', cells: 0, capacity: 0, hoursPerDay: 24 };
const CHOICE_KEY = 'elab.battery';

export function loadChoice(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): BatteryChoice {
  try {
    const saved = JSON.parse(storage?.getItem(CHOICE_KEY) ?? '{}') as Partial<Record<keyof BatteryChoice, unknown>> | null;
    const number = (key: 'cells' | 'capacity' | 'hoursPerDay', max: number): number => {
      const v = saved?.[key];
      return typeof v === 'number' && v >= 0 && v <= max ? v : DEFAULT_CHOICE[key];
    };
    const type = typeof saved?.type === 'string' && Object.hasOwn(BATTERY_TYPES, saved.type) ? saved.type : DEFAULT_CHOICE.type;
    return { type, cells: Math.round(number('cells', 100)), capacity: number('capacity', 1e7), hoursPerDay: number('hoursPerDay', 24) || DEFAULT_CHOICE.hoursPerDay };
  } catch {
    return DEFAULT_CHOICE;
  }
}

export function saveChoice(choice: BatteryChoice, storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage): void {
  try {
    storage?.setItem(CHOICE_KEY, JSON.stringify(choice));
  } catch {
    // Sin almacenamiento, la elección dura lo que la ventana.
  }
}

/** Rendimiento típico de un convertidor conmutado. */
export const CONVERTER_EFFICIENCY = 0.85;

export interface Estimate {
  readonly pack: BatteryPack;
  readonly cells: number;
  /** Tensión media de la batería (V). */
  readonly volts: number;
  /** Corriente que se le pediría (A). */
  readonly amps: number;
  readonly hours: number;
  /** Hace falta un convertidor: la batería da menos tensión que la fuente, o la fuente es alterna. */
  readonly converter: boolean;
  /** Se le pide más corriente de la que aguanta. */
  readonly overloaded: boolean;
}

/** Cuánto duraría una batería en lugar de las fuentes del circuito; null si nada gasta. */
export function estimateRuntime({ supplies, watts }: Consumption, choice: BatteryChoice): Estimate | null {
  const type = BATTERY_TYPES[choice.type];
  const main = supplies.reduce<SupplyRow | null>((best, r) => (r.watts > (best?.watts ?? 0) ? r : best), null);
  if (!type || !main || !(watts > 0)) return null;
  const cellVolts = averageVoltage(batteryPack(type, 1));
  const alternating = main.kind === 'ac';
  const needed = Math.max(0, ...supplies.filter((r) => r.kind !== 'ac' && r.watts > 0).map((r) => r.volts));
  // En serie, las justas para llegar a la tensión de la fuente mayor; con alterna, unos 12 V para el inversor.
  const cells = choice.cells || Math.max(1, Math.ceil((alternating ? 12 : needed) / cellVolts - 0.05));
  const pack = batteryPack(type, cells, choice.capacity > 0 ? choice.capacity / 1000 : type.capacity);
  const volts = averageVoltage(pack);
  const converter = alternating || volts < needed * 0.9;
  // Sin convertidor la corriente es la misma: lo que sobra de tensión se pierde en el regulador.
  const amps = converter ? watts / CONVERTER_EFFICIENCY / volts : watts / needed;
  return { pack, cells, volts, amps, hours: runtimeHours(pack, amps), converter, overloaded: amps > pack.maxCurrent };
}

const HOURS_PER_YEAR = 24 * 365;
/** Más allá, lo que manda es que la pila se descarga sola. */
const SHELF_YEARS = 5;

/** «45 min», «3 h 20 min», «12 días», «2 años». */
export function formatDuration(hours: number): string {
  if (!(hours > 0)) return t('nada');
  if (hours > SHELF_YEARS * HOURS_PER_YEAR) return t('más de {0} años', { 0: SHELF_YEARS });
  if (hours >= 2 * HOURS_PER_YEAR) return t('{0} años', { 0: Math.round(hours / HOURS_PER_YEAR) });
  if (hours >= 72) return t('{0} días', { 0: Math.round(hours / 24) });
  const minutes = Math.round(hours * 60);
  if (minutes < 1) return t('menos de 1 min');
  if (minutes < 60) return t('{0} min', { 0: minutes });
  const rest = minutes % 60;
  return rest === 0 || minutes >= 24 * 60 ? t('{0} h', { 0: Math.round(minutes / 60) }) : t('{0} h {1} min', { 0: Math.floor(minutes / 60), 1: rest });
}

export type BatteryOutlook = { readonly state: 'draining' | 'charging'; readonly hours: number } | { readonly state: 'idle' | 'empty' | 'full' };

/** Corriente (A) por debajo de la que una batería ni se gasta ni se carga. */
const RESTING = 1e-7;

/** Lo que le queda a una batería del circuito con el gasto medido, o lo que tarda en cargarse. */
export function batteryOutlook(row: SupplyRow): BatteryOutlook | null {
  if (!row.battery) return null;
  const { state, charge } = row.battery;
  if (row.amps < -RESTING) return charge >= 0.999 ? { state: 'full' } : { state: 'charging', hours: ((1 - charge) * state.capacity) / -row.amps };
  if (row.amps <= RESTING) return { state: 'idle' };
  const hours = runtimeHours(state, row.amps, charge);
  return hours > 0 ? { state: 'draining', hours } : { state: 'empty' };
}
