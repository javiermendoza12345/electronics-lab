import { MAX_TEMPERATURE, PACKAGE_THERMAL, dissipatedPower, thermalReading, type HeatOutcome, type ThermalPart, type AnalogCircuit, type AnalogResult, type PackageThermal, type ThermalReading } from '@elab/analog';
import type { ComponentInstance } from '@elab/schema';
import { resolveType } from '../app/catalog';

/** Temperatura del aire si el proyecto no fija otra (°C). */
export const DEFAULT_AMBIENT = 25;

/** Lo que se calienta una pieza en la última simulación. */
export interface ThermalRow extends ThermalReading {
  readonly componentId: string;
  readonly ref: string;
  /** Modelo o nombre de la pieza («TIP31C», «Regulador 7805 (5 V)»). */
  readonly part: string;
  readonly package: PackageThermal;
  readonly watts: number;
  /** Disipador que ya lleva puesto (°C/W); 0 si ninguno. */
  readonly heatsink: number;
  /** Temperatura que tendría si el calor no cambiara su comportamiento; null si no se simuló ese efecto. */
  readonly cold: number | null;
  /** Regulador que se protege: parte de su tensión que da de media (0 a 1); null si no se protege. */
  readonly level: number | null;
  /** Embalamiento térmico: en frío iría bien, pero el calor la calienta cada vez más, sin equilibrio. */
  readonly runaway: boolean;
}

/** Temperatura para mostrar: por encima del tope de los modelos, el número ya no significa nada. */
export const formatJunction = (celsius: number): string => (celsius > MAX_TEMPERATURE ? `> ${MAX_TEMPERATURE} °C` : `${Math.round(celsius)} °C`);

interface Part extends ThermalPart {
  readonly inst: ComponentInstance;
  readonly part: string;
}

/** Las piezas con datos térmicos: transistores, diodos y reguladores. */
function thermalParts(components: readonly ComponentInstance[]): Part[] {
  return components.flatMap((c): Part[] => {
    const def = resolveType(c.typeId);
    const value = (key: string) => c.props[key] ?? def?.properties.find((p) => p.key === key)?.default;
    const model = value('model');
    const spec = PACKAGE_THERMAL[c.typeId] ?? (typeof model === 'string' ? PACKAGE_THERMAL[model] : undefined);
    if (!def || !spec || c.typeId === 'semiconductor.bridge-rectifier') return [];
    const heatsink = value('heatsink');
    return [{ inst: c, package: spec, part: PACKAGE_THERMAL[c.typeId] ? def.name : String(model), heatsink: typeof heatsink === 'number' ? heatsink : 0 }];
  });
}

/** Lo mismo, por id de componente, para buscar el equilibrio térmico. */
export const heatParts = (components: readonly ComponentInstance[]): Map<string, ThermalPart> => new Map(thermalParts(components).map((p) => [p.inst.id, p]));

const HEAT_KEY = 'elab.heat';

/** ¿Cambia el calor el comportamiento de las piezas? Por defecto sí. */
export function heatEnabled(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): boolean {
  try {
    return storage?.getItem(HEAT_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function setHeatEnabled(on: boolean, storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage): void {
  try {
    storage?.setItem(HEAT_KEY, on ? 'on' : 'off');
  } catch {
    // Sin almacenamiento (modo privado): solo dura esta sesión.
  }
}

/** Transistores, diodos y reguladores del circuito, de la unión más caliente a la más fría. */
export function thermalReport(components: readonly ComponentInstance[], circuit: AnalogCircuit, result: AnalogResult, ambient: number = DEFAULT_AMBIENT, heat: HeatOutcome | null = null): ThermalRow[] {
  const parts = thermalParts(components);
  const power = dissipatedPower(circuit, result, new Set(parts.map((p) => p.inst.id)));
  return parts
    .flatMap(({ inst, package: spec, part, heatsink }): ThermalRow[] => {
      const dissipated = power.get(inst.id);
      if (dissipated === undefined) return [];
      // Un redondeo por debajo de cero no enfría la pieza.
      const watts = Math.max(0, dissipated);
      const limited = heat?.throttled.get(inst.id);
      const reading = thermalReading(spec, watts, ambient, heatsink);
      // El disipador que necesita es el que le deja dar toda su tensión, no la recortada.
      const heatsinkNeeded = limited ? thermalReading(spec, limited.fullWatts, ambient, heatsink).heatsinkNeeded : reading.heatsinkNeeded;
      const cold = heat?.cold.get(inst.id) ?? null;
      const runaway = cold !== null && cold <= spec.maxJunction && (heat?.temperatures.get(inst.id) ?? 0) >= MAX_TEMPERATURE;
      return [{ componentId: inst.id, ref: inst.ref, part, package: spec, watts, heatsink, ...reading, heatsinkNeeded, cold, level: limited?.level ?? null, runaway }];
    })
    .sort((a, b) => b.junction - a.junction);
}
