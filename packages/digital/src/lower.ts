import type { ComponentDefinition, PropertyValue } from '@elab/component-sdk';
import { pinKey, type Diagnostic, type Net, type Netlist } from '@elab/netlist';
import type { ComponentInstance } from '@elab/schema';
import { COMBINATIONAL_PINS } from './combinational.js';
import { MODEL_DELAY_NS, MODEL_PINS, type Device, type DeviceModel, type DeviceParams, type DigitalCircuit } from './ir.js';
import type { GateOp } from './logic.js';

const MODELS: ReadonlySet<string> = new Set<DeviceModel>(['GATE', 'DFF', 'TFF', 'JKFF', 'SRLATCH', 'COUNTER4', ...(Object.keys(COMBINATIONAL_PINS) as DeviceModel[]), 'SWITCH', 'CLOCK', 'PROBE', 'HEX']);
const GATE_OPS: ReadonlySet<string> = new Set<GateOp>(['AND', 'OR', 'NAND', 'NOR', 'XOR', 'XNOR', 'NOT', 'BUF']);
/** Frecuencia máxima de un reloj: con retardos de 10 a 20 ns, más rápido no tiene sentido. */
export const MAX_CLOCK_HZ = 10_000_000;

export interface DigitalLowerResult {
  readonly circuit: DigitalCircuit;
  readonly diagnostics: readonly Diagnostic[];
}

/** Modelo digital de un componente, o undefined si no tiene. */
export function digitalModel(def: ComponentDefinition): DeviceModel | undefined {
  const binding = def.models.digital;
  const element = binding?.kind === 'digital' ? binding['element'] : undefined;
  return typeof element === 'string' && MODELS.has(element) ? (element as DeviceModel) : undefined;
}

/** Componentes que no hacen nada en lógica pero pueden estar en el esquema (tierra, protoboard). */
function isPassThrough(def: ComponentDefinition): boolean {
  const analog = def.models.mna ?? def.models.ngspice;
  return analog?.kind === 'analog' && ['GND', 'BUS', 'BLOCK', 'PORT'].includes(String(analog['element']));
}

function prop(def: ComponentDefinition, inst: ComponentInstance, key: string): PropertyValue | undefined {
  return inst.props[key] ?? def.properties.find((p) => p.key === key)?.default;
}

function isolated(net: Net | undefined): boolean {
  return !net || (net.pins.length === 1 && net.labels.length === 0 && !net.isGround);
}

/** Parámetros del dispositivo; un mensaje de error si algún valor no es válido. */
function paramsOf(model: DeviceModel, def: ComponentDefinition, inst: ComponentInstance): DeviceParams | string {
  switch (model) {
    case 'GATE': {
      const op = def.models.digital?.['op'];
      return typeof op === 'string' && GATE_OPS.has(op) ? { op: op as GateOp } : 'operación lógica';
    }
    case 'SWITCH':
      return { value: String(prop(def, inst, 'value')) === '1' ? 1 : 0 };
    case 'CLOCK': {
      const f = Number(prop(def, inst, 'frequency'));
      if (!(f > 0 && f <= MAX_CLOCK_HZ)) return 'frecuencia';
      return { halfPeriod: Math.max(1, Math.round(5e8 / f)) };
    }
    case 'DECODER4':
    case 'DECODER8':
      return { activeLow: String(prop(def, inst, 'active')) !== '1' };
    case 'COUNTER4':
      return { initial: 0 };
    case 'DFF':
    case 'TFF':
    case 'JKFF':
    case 'SRLATCH':
      return { initial: String(prop(def, inst, 'initial')) === '1' ? 1 : 0 };
    default:
      return {};
  }
}

/** Pines de entrada de una compuerta: los `digital-in` del símbolo, en orden. */
function inputPins(model: DeviceModel, def: ComponentDefinition): readonly string[] {
  return model === 'GATE' ? def.pins.filter((p) => p.kind === 'digital-in').map((p) => p.id) : MODEL_PINS[model].inputs;
}

/**
 * Traduce la netlist a un circuito digital. Un componente sin modelo digital (una
 * resistencia, un LED) da un error: en esta versión no hay simulación mixta.
 */
export function lowerToDigital(netlist: Netlist, resolve: (typeId: string) => ComponentDefinition | undefined): DigitalLowerResult {
  const diagnostics: Diagnostic[] = netlist.diagnostics.filter((d) => d.severity === 'error');
  const nets = new Map(netlist.nets.map((n) => [n.id, n]));
  const devices: Device[] = [];
  const used = new Set<string>();

  for (const inst of netlist.components) {
    const def = resolve(inst.typeId);
    if (def && isPassThrough(def)) continue;
    const model = def ? digitalModel(def) : undefined;
    if (!def || !model) {
      diagnostics.push({
        source: 'circuit',
        severity: 'error',
        code: 'NO_DIGITAL_MODEL',
        message: `${inst.ref}: ${def?.name ?? inst.typeId} no tiene modelo lógico. La simulación digital solo admite componentes digitales.`,
        hint: 'Quítalo, o usa la simulación analógica para este circuito.',
        targets: [{ componentId: inst.id }],
      });
      continue;
    }
    const params = paramsOf(model, def, inst);
    if (typeof params === 'string') {
      diagnostics.push({
        source: 'circuit',
        severity: 'error',
        code: 'INVALID_VALUE',
        message: `${inst.ref}: el valor de ${params} no es válido para simular.`,
        targets: [{ componentId: inst.id }],
      });
      continue;
    }
    const netOf = (pin: string): string | null => {
      const id = netlist.netOfPin.get(pinKey(inst.id, pin));
      if (id === undefined || isolated(nets.get(id))) return null;
      used.add(id);
      return id;
    };
    devices.push({
      componentId: inst.id,
      ref: inst.ref,
      model,
      inputs: inputPins(model, def).map(netOf),
      outputs: MODEL_PINS[model].outputs.map(netOf),
      delay: MODEL_DELAY_NS[model],
      params,
    });
  }

  if (devices.length === 0 && diagnostics.length === 0) {
    diagnostics.push({ source: 'circuit', severity: 'error', code: 'EMPTY_CIRCUIT', message: 'No hay nada que simular: añade compuertas, entradas y sondas.', targets: [] });
  }
  const groundNets = netlist.nets.filter((n) => n.isGround && used.has(n.id)).map((n) => n.id);
  return { circuit: { nets: [...used].sort((a, b) => a.localeCompare(b)), devices, groundNets }, diagnostics };
}
