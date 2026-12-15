import type { ComponentDefinition, PropertyValue } from '@elab/component-sdk';
import { pinKey, type Diagnostic, type Netlist } from '@elab/netlist';
import type { ComponentInstance } from '@elab/schema';
import { GROUND, type AnalogCircuit, type Control, type Element, type McuBinding, type Probe } from './ir.js';
import { DIODE_MODELS, LED_MODELS } from './models.js';

/**
 * Elementos analógicos que un componente del catálogo puede declarar en
 * `models.ngspice` / `models.mna` como `{ kind: 'analog', element }`.
 */
export type AnalogElementKind = 'R' | 'POT' | 'C' | 'L' | 'VDC' | 'VSIN' | 'IDC' | 'D' | 'LED' | 'SW' | 'BTN' | 'GND' | 'VM' | 'AM' | 'SCOPE' | 'MCU';

export const ANALOG_ELEMENT_KINDS: ReadonlySet<string> = new Set<AnalogElementKind>([
  'R', 'POT', 'C', 'L', 'VDC', 'VSIN', 'IDC', 'D', 'LED', 'SW', 'BTN', 'GND', 'VM', 'AM', 'SCOPE', 'MCU',
]);

/** Resistencia de un interruptor cerrado y mínima de cada mitad del potenciómetro. */
export const R_CLOSED = 1e-3;
/** Resistencia de un interruptor abierto en tiempo real (la topología no cambia al pulsar). */
export const R_OPEN = 1e12;

/** Tensiones de los pines de alimentación de una placa. */
const BOARD_SUPPLIES: Readonly<Record<string, number>> = { '5V': 5, '3V3': 3.3 };

export interface LowerOptions {
  /**
   * Simulación en tiempo real (co-simulación con microcontroladores): los pulsadores,
   * interruptores y potenciómetros quedan como mandos y las placas se admiten.
   */
  readonly realtime?: boolean;
}

export interface LowerResult {
  readonly circuit: AnalogCircuit;
  readonly diagnostics: readonly Diagnostic[];
}

/** Tipo de elemento analógico de un componente, o undefined si no tiene modelo. */
export function analogKind(def: ComponentDefinition): AnalogElementKind | undefined {
  const binding = def.models.ngspice ?? def.models.mna;
  const element = binding?.kind === 'analog' ? binding['element'] : undefined;
  return typeof element === 'string' && ANALOG_ELEMENT_KINDS.has(element) ? (element as AnalogElementKind) : undefined;
}

/**
 * Traduce la netlist del esquema a elementos analógicos. Un componente sin modelo o
 * con valores imposibles produce un diagnóstico de error; nunca se omite en silencio.
 */
export function lowerToAnalog(netlist: Netlist, resolve: (typeId: string) => ComponentDefinition | undefined, options: LowerOptions = {}): LowerResult {
  const realtime = options.realtime === true;
  const diagnostics: Diagnostic[] = netlist.diagnostics.filter((d) => d.severity === 'error').slice();
  const elements: Element[] = [];
  const probes: Probe[] = [];
  const controls: Control[] = [];
  const mcus: McuBinding[] = [];
  const usedNames = new Set<string>();

  const uniqueName = (letter: string, ref: string): string => {
    const base = `${letter}_${ref.replace(/[^A-Za-z0-9_]/g, '_')}`;
    let name = base;
    for (let i = 2; usedNames.has(name.toLowerCase()); i++) name = `${base}_${i}`;
    usedNames.add(name.toLowerCase());
    return name;
  };

  for (const inst of netlist.components) {
    const def = resolve(inst.typeId);
    const kind = def ? analogKind(def) : undefined;
    if (!def || !kind) {
      diagnostics.push({
        source: 'circuit',
        severity: 'error',
        code: 'NO_ANALOG_MODEL',
        message: `${inst.ref}: ${def?.name ?? inst.typeId} no tiene modelo para la simulación analógica.`,
        hint: 'Quítalo del circuito para simular.',
        targets: [{ componentId: inst.id }],
      });
      continue;
    }
    const net = (pin: string): string => netlist.netOfPin.get(pinKey(inst.id, pin)) ?? GROUND;
    const num = (key: string): number => numberProp(def, inst, key);
    const base = { componentId: inst.id };
    const bad = (prop: string): void => {
      diagnostics.push({
        source: 'circuit',
        severity: 'error',
        code: 'INVALID_VALUE',
        message: `${inst.ref}: el valor de ${prop} no es válido para simular.`,
        targets: [{ componentId: inst.id }],
      });
    };

    switch (kind) {
      case 'R': {
        const r = num('resistance');
        if (!(r > 0)) bad('resistencia');
        elements.push({ ...base, kind: 'R', name: uniqueName('R', inst.ref), a: net('1'), b: net('2'), value: r });
        break;
      }
      case 'POT': {
        const r = num('resistance');
        const pos = Math.min(100, Math.max(0, num('position'))) / 100;
        if (!(r > 0)) bad('resistencia');
        const a = uniqueName('R', `${inst.ref}_a`);
        const b = uniqueName('R', `${inst.ref}_b`);
        elements.push({ ...base, kind: 'R', name: a, a: net('1'), b: net('W'), value: Math.max(R_CLOSED, r * pos) });
        elements.push({ ...base, kind: 'R', name: b, a: net('W'), b: net('2'), value: Math.max(R_CLOSED, r * (1 - pos)) });
        if (realtime) controls.push({ kind: 'pot', componentId: inst.id, elements: [a, b], total: r, position: pos });
        break;
      }
      case 'C': {
        const c = num('capacitance');
        if (!(c > 0)) bad('capacidad');
        const [a, b] = def.pins.some((p) => p.id === '+') ? ['+', '-'] : ['1', '2'];
        elements.push({ ...base, kind: 'C', name: uniqueName('C', inst.ref), a: net(a), b: net(b), value: c, ic: num('initialVoltage') });
        break;
      }
      case 'L': {
        const l = num('inductance');
        if (!(l > 0)) bad('inductancia');
        elements.push({ ...base, kind: 'L', name: uniqueName('L', inst.ref), a: net('1'), b: net('2'), value: l, ic: num('initialCurrent') });
        break;
      }
      case 'VDC':
        elements.push({ ...base, kind: 'V', name: uniqueName('V', inst.ref), p: net('+'), n: net('-'), dc: num('voltage') });
        break;
      case 'VSIN': {
        const sine = { offset: num('offset'), amplitude: num('amplitude'), frequency: num('frequency'), phaseDeg: num('phase') };
        if (!(sine.frequency > 0)) bad('frecuencia');
        elements.push({
          ...base,
          kind: 'V',
          name: uniqueName('V', inst.ref),
          p: net('+'),
          n: net('-'),
          dc: sine.offset + sine.amplitude * Math.sin((sine.phaseDeg * Math.PI) / 180),
          sine,
          ac: { magnitude: sine.amplitude, phaseDeg: sine.phaseDeg },
        });
        break;
      }
      case 'IDC':
        elements.push({ ...base, kind: 'I', name: uniqueName('I', inst.ref), p: net('+'), n: net('-'), dc: num('current') });
        break;
      case 'D':
      case 'LED': {
        const key = kind === 'D' ? String(prop(def, inst, 'model')) : String(prop(def, inst, 'color'));
        const model = kind === 'D' ? DIODE_MODELS[key] : LED_MODELS[key];
        if (!model) {
          bad(kind === 'D' ? 'modelo' : 'color');
          break;
        }
        elements.push({ ...base, kind: 'D', name: uniqueName('D', inst.ref), a: net('A'), k: net('K'), model });
        break;
      }
      case 'SW':
      case 'BTN': {
        const closed = kind === 'SW' && prop(def, inst, 'closed') === true;
        if (realtime) {
          const name = uniqueName('R', inst.ref);
          elements.push({ ...base, kind: 'R', name, a: net('1'), b: net('2'), value: closed ? R_CLOSED : R_OPEN });
          controls.push({ kind: kind === 'SW' ? 'switch' : 'button', componentId: inst.id, element: name, closed });
        } else if (closed) {
          elements.push({ ...base, kind: 'R', name: uniqueName('R', inst.ref), a: net('1'), b: net('2'), value: R_CLOSED });
        }
        break;
      }
      case 'MCU': {
        if (!realtime) {
          diagnostics.push({
            source: 'circuit',
            severity: 'error',
            code: 'REALTIME_ONLY',
            message: `${inst.ref}: ${def.name} solo se simula en tiempo real, junto con su programa.`,
            hint: 'Carga un programa en la placa y pulsa Ejecutar.',
            targets: [{ componentId: inst.id }],
          });
          break;
        }
        const nets: Record<string, string> = {};
        const drivers: Record<string, string> = {};
        for (const pin of def.pins) {
          if (pin.ground === true) continue;
          nets[pin.id] = net(pin.id);
          const supply = BOARD_SUPPLIES[pin.id];
          if (supply !== undefined) {
            elements.push({ ...base, kind: 'V', name: uniqueName('V', `${inst.ref}_${pin.id}`), p: net(pin.id), n: GROUND, dc: supply });
          } else if (pin.kind !== 'power') {
            const name = uniqueName('P', `${inst.ref}_${pin.id}`);
            drivers[pin.id] = name;
            elements.push({ ...base, kind: 'P', name, node: net(pin.id), pin: pin.id });
          }
        }
        const board = def.models.avr?.['board'];
        mcus.push({ componentId: inst.id, ref: inst.ref, board: typeof board === 'string' ? board : def.typeId, nets, drivers });
        break;
      }
      case 'AM': {
        const name = uniqueName('V', inst.ref);
        elements.push({ ...base, kind: 'V', name, p: net('+'), n: net('-'), dc: 0 });
        probes.push({ kind: 'current', componentId: inst.id, label: inst.ref, element: name });
        break;
      }
      case 'VM':
        probes.push({ kind: 'voltage', componentId: inst.id, label: inst.ref, plus: net('+'), minus: net('-') });
        break;
      case 'SCOPE':
        probes.push({ kind: 'voltage', componentId: inst.id, label: `${inst.ref} CH1`, plus: net('CH1'), minus: net('REF') });
        probes.push({ kind: 'voltage', componentId: inst.id, label: `${inst.ref} CH2`, plus: net('CH2'), minus: net('REF') });
        break;
      case 'GND':
        break;
    }
  }

  if (elements.length === 0 && diagnostics.length === 0) {
    diagnostics.push({ source: 'circuit', severity: 'error', code: 'EMPTY_CIRCUIT', message: 'No hay nada que simular: añade fuentes y componentes.', targets: [] });
  }

  const nodes = new Set<string>();
  for (const e of elements) for (const n of elementNodes(e)) if (n !== GROUND) nodes.add(n);
  for (const p of probes) if (p.kind === 'voltage') for (const n of [p.plus, p.minus]) if (n !== GROUND) nodes.add(n);
  const circuit: AnalogCircuit = { nodes: [...nodes], elements, probes, ...(controls.length > 0 ? { controls } : {}), ...(mcus.length > 0 ? { mcus } : {}) };
  return { circuit, diagnostics };
}

export function elementNodes(e: Element): readonly string[] {
  switch (e.kind) {
    case 'V':
    case 'I':
      return [e.p, e.n];
    case 'D':
      return [e.a, e.k];
    case 'P':
      return [e.node];
    default:
      return [e.a, e.b];
  }
}

function prop(def: ComponentDefinition, inst: ComponentInstance, key: string): PropertyValue | undefined {
  return inst.props[key] ?? def.properties.find((p) => p.key === key)?.default;
}

function numberProp(def: ComponentDefinition, inst: ComponentInstance, key: string): number {
  const v = prop(def, inst, key);
  return typeof v === 'number' && Number.isFinite(v) ? v : Number.NaN;
}
