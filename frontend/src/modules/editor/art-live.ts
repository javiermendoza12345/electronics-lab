import type { DeviceState } from '@elab/arduino';
import { indicatorValue, supplyReadings, type AnalogCircuit, type AnalogResult } from '@elab/analog';
import { useState } from 'react';
import type { LiveFrame } from '../../stores/editor-store';
import { transientMains } from '../../stores/installation';
import { ledBrightness } from '../../stores/simulation';
import type { LiveOverlayState } from './CircuitCanvas';
import type { ArtLive } from './realistic/art-kit';

/** Muestras que se guardan por canal de osciloscopio para dibujar su pantalla. */
export const TRACE_POINTS = 80;

/**
 * Estado que cada pieza realista dibuja sobre sí misma: luz de segmentos y LED RGB,
 * relés activados, cifra de polímetros y displays y traza de osciloscopios.
 */
export function buildArtLive(input: {
  readonly overlay: LiveOverlayState | undefined;
  readonly readings: ReadonlyMap<string, string> | undefined;
  readonly circuit: AnalogCircuit | null;
  readonly indicators: (componentId: string) => number | undefined;
  readonly traces: ReadonlyMap<string, readonly (readonly number[])[]>;
  readonly devices?: Readonly<Record<string, DeviceState>> | undefined;
  /** Carga de cada batería (0 a 1). */
  readonly charges?: ReadonlyMap<string, number> | undefined;
  /** Segundos simulados: de ellos sale el giro de los motores. */
  readonly time?: number | undefined;
}): Map<string, ArtLive> {
  const parts = new Map<string, Map<string, number>>();
  for (const [key, amps] of input.overlay?.ledCurrents ?? []) {
    const at = key.indexOf(':');
    if (at < 0) continue;
    const id = key.slice(0, at);
    const map = parts.get(id) ?? new Map<string, number>();
    map.set(key.slice(at + 1), ledBrightness(amps));
    parts.set(id, map);
  }
  const ids = new Set([...parts.keys(), ...(input.readings?.keys() ?? []), ...input.traces.keys(), ...Object.keys(input.devices ?? {}), ...(input.charges?.keys() ?? [])]);
  const relays = (input.circuit?.indicators ?? []).filter((i) => i.kind === 'relay');
  for (const r of relays) ids.add(r.componentId);
  const mains = new Map((input.circuit?.indicators ?? []).filter((i) => i.kind === 'load' || i.kind === 'motor3' || i.kind === 'contactor').map((i) => [i.componentId, i.kind]));
  for (const id of mains.keys()) ids.add(id);
  for (const id of input.overlay?.pressed ?? []) if (!id.includes(':')) ids.add(id);
  const out = new Map<string, ArtLive>();
  for (const id of ids) {
    const relay = relays.find((r) => r.componentId === id);
    const coil = relay ? input.indicators(id) : undefined;
    const reading = input.readings?.get(id);
    const traces = input.traces.get(id);
    const p = parts.get(id);
    const device = input.devices?.[id];
    const charge = input.charges?.get(id);
    const kind = mains.get(id);
    const level = kind ? input.indicators(id) : undefined;
    out.set(id, {
      ...(p ? { parts: p } : {}),
      ...(reading === undefined ? {} : { reading }),
      ...(relay && coil !== undefined ? { active: coil >= relay.pickup } : {}),
      ...(traces ? { traces } : {}),
      ...(device ? { device } : {}),
      ...(charge === undefined ? {} : { charge }),
      ...(level === undefined ? {} : kind === 'contactor' ? { active: level > 0.5 } : { level, angle: spin(level, input.time ?? 0) }),
      ...(input.overlay?.pressed.has(id) ? { pressed: true } : {}),
    });
  }
  return out;
}

/** Grados por segundo a los que se dibuja girar un motor: a su velocidad real parecería quieto. */
const VISIBLE_SPIN = 400;

/** Ángulo de las aspas en ese instante, en el sentido de giro; quietas si no hay velocidad. */
const spin = (level: number, time: number): number => (Math.abs(level) < 0.05 ? 0 : (Math.sign(level) * VISIBLE_SPIN * time) % 360);

/** Carga de cada batería: la del fotograma en tiempo real o la del final de la simulación. */
export function batteryCharges(source: { readonly frame: LiveFrame } | { readonly circuit: AnalogCircuit; readonly result: AnalogResult }): Map<string, number> {
  const readings = 'frame' in source ? source.frame.supplies.map((s) => [s.componentId, s.charge] as const) : supplyReadings(source.circuit, source.result).map((r) => [r.supply.componentId, r.charge] as const);
  return new Map(readings.filter((r): r is readonly [string, number] => r[1] !== undefined));
}

/** Corriente de cada actuador en un punto de operación (para saber si un relé está activado). */
export function opIndicator(circuit: AnalogCircuit, result: AnalogResult, componentId: string): number | undefined {
  if (result.analysis === 'tran') return transientMains(circuit, result).get(componentId);
  if (result.analysis !== 'op') return undefined;
  const ind = circuit.indicators?.find((i) => i.componentId === componentId);
  if (!ind) return undefined;
  const v = (net: string): number => result.voltages[net]?.[0] ?? 0;
  return indicatorValue(ind, v(ind.plus) - v(ind.minus));
}

/** Trazas de los osciloscopios de un transitorio, remuestreadas a {@link TRACE_POINTS} puntos. */
export function transientTraces(circuit: AnalogCircuit, result: AnalogResult): Map<string, number[][]> {
  const out = new Map<string, number[][]>();
  if (result.analysis !== 'tran') return out;
  for (const p of circuit.probes) {
    if (p.kind !== 'voltage' || !/ CH\d$/.test(p.label)) continue;
    const plus = result.voltages[p.plus];
    const minus = result.voltages[p.minus];
    if (!plus) continue;
    const n = plus.length;
    const series = Array.from({ length: Math.min(TRACE_POINTS, n) }, (_, i) => {
      const k = Math.floor((i * (n - 1)) / Math.max(1, Math.min(TRACE_POINTS, n) - 1));
      return (plus[k] ?? 0) - (minus?.[k] ?? 0);
    });
    out.set(p.componentId, [...(out.get(p.componentId) ?? []), series]);
  }
  return out;
}

/** Añade las lecturas de un fotograma a las trazas de cada osciloscopio. */
function appendFrame(prev: ReadonlyMap<string, readonly (readonly number[])[]>, frame: LiveFrame): Map<string, number[][]> {
  const next = new Map([...prev].map(([k, v]) => [k, v.map((s) => [...s])]));
  frame.circuit.probes.forEach((p, i) => {
    const channel = / CH(\d)$/.exec(p.label)?.[1];
    if (p.kind !== 'voltage' || channel === undefined) return;
    const list = next.get(p.componentId) ?? [];
    const series = list[Number(channel) - 1] ?? [];
    series.push(frame.probes[i] ?? 0);
    if (series.length > TRACE_POINTS) series.splice(0, series.length - TRACE_POINTS);
    list[Number(channel) - 1] = series;
    next.set(p.componentId, list);
  });
  return next;
}

const NO_TRACES: ReadonlyMap<string, readonly (readonly number[])[]> = new Map();

/** Trazas de los osciloscopios en tiempo real: las últimas muestras de cada fotograma. */
export function useLiveTraces(frame: LiveFrame | null): ReadonlyMap<string, readonly (readonly number[])[]> {
  const [state, setState] = useState<{ readonly frame: LiveFrame | null; readonly traces: ReadonlyMap<string, readonly (readonly number[])[]> }>({ frame: null, traces: NO_TRACES });
  if (state.frame !== frame) setState({ frame, traces: frame ? appendFrame(state.traces, frame) : NO_TRACES });
  return state.traces;
}
