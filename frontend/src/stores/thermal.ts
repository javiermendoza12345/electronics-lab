import { PACKAGE_THERMAL, dissipatedPower, thermalReading, type AnalogCircuit, type AnalogResult, type PackageThermal, type ThermalReading } from '@elab/analog';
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
}

/** Transistores, diodos y reguladores del circuito, de la unión más caliente a la más fría. */
export function thermalReport(components: readonly ComponentInstance[], circuit: AnalogCircuit, result: AnalogResult, ambient: number = DEFAULT_AMBIENT): ThermalRow[] {
  const parts = components.flatMap((c) => {
    const def = resolveType(c.typeId);
    const value = (key: string) => c.props[key] ?? def?.properties.find((p) => p.key === key)?.default;
    const model = value('model');
    const spec = PACKAGE_THERMAL[c.typeId] ?? (typeof model === 'string' ? PACKAGE_THERMAL[model] : undefined);
    if (!def || !spec || c.typeId === 'semiconductor.bridge-rectifier') return [];
    const heatsink = value('heatsink');
    return [{ inst: c, spec, part: PACKAGE_THERMAL[c.typeId] ? def.name : String(model), heatsink: typeof heatsink === 'number' ? heatsink : 0 }];
  });
  const power = dissipatedPower(circuit, result, new Set(parts.map((p) => p.inst.id)));
  return parts
    .flatMap(({ inst, spec, part, heatsink }): ThermalRow[] => {
      const watts = power.get(inst.id);
      if (watts === undefined) return [];
      // Un redondeo por debajo de cero no enfría la pieza.
      const reading = thermalReading(spec, Math.max(0, watts), ambient, heatsink);
      return [{ componentId: inst.id, ref: inst.ref, part, package: spec, watts: Math.max(0, watts), heatsink, ...reading }];
    })
    .sort((a, b) => b.junction - a.junction);
}
