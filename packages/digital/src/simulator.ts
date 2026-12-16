import { SEQUENTIAL, evaluate, initialState, stateOutputs, unconnectedInput, type DeviceState } from './behavior.js';
import type { DigitalCircuit } from './ir.js';
import { L0, LZ, resolve, type Logic } from './logic.js';

/** Cambios de una red a lo largo del tiempo (instantes en ns, crecientes). */
export interface Wave {
  readonly t: number[];
  readonly v: Logic[];
}

export interface DigitalResult {
  /** Fin de la simulación, en ns. */
  readonly stop: number;
  readonly waves: Readonly<Record<string, Wave>>;
  /** Valor de cada red al final. */
  readonly final: Readonly<Record<string, Logic>>;
  readonly events: number;
  /** Se alcanzó el límite de eventos antes de `stop`: el resultado llega hasta `stop` real. */
  readonly truncated: boolean;
  /** Quedaban eventos pendientes al llegar a `stop` sin relojes: el circuito oscila. */
  readonly unsettled: boolean;
}

export interface RunOptions {
  /** Instante final, en ns. */
  readonly stop: number;
  readonly maxEvents?: number;
  /** Guardar la forma de onda de cada red (si no, solo el valor final). */
  readonly record?: boolean;
}

export class DigitalError extends Error {
  override readonly name = 'DigitalError';
}

interface Slot {
  readonly net: number;
  value: Logic;
  projected: Logic;
  version: number;
}

/** Montículo binario de eventos ordenados por instante y orden de llegada. */
class EventQueue {
  readonly #t: number[] = [];
  readonly #seq: number[] = [];
  readonly #slot: number[] = [];
  readonly #value: Logic[] = [];
  readonly #version: number[] = [];
  #counter = 0;

  get size(): number {
    return this.#t.length;
  }

  peekTime(): number {
    return this.#t[0] ?? Number.POSITIVE_INFINITY;
  }

  push(t: number, slot: number, value: Logic, version: number): void {
    this.#t.push(t);
    this.#seq.push(this.#counter++);
    this.#slot.push(slot);
    this.#value.push(value);
    this.#version.push(version);
    this.#up(this.#t.length - 1);
  }

  pop(): { t: number; slot: number; value: Logic; version: number } {
    const top = { t: this.#t[0] ?? 0, slot: this.#slot[0] ?? 0, value: this.#value[0] ?? LZ, version: this.#version[0] ?? 0 };
    const last = this.#t.length - 1;
    this.#swap(0, last);
    this.#t.pop();
    this.#seq.pop();
    this.#slot.pop();
    this.#value.pop();
    this.#version.pop();
    this.#down(0);
    return top;
  }

  #less(a: number, b: number): boolean {
    const ta = this.#t[a] ?? 0;
    const tb = this.#t[b] ?? 0;
    return ta < tb || (ta === tb && (this.#seq[a] ?? 0) < (this.#seq[b] ?? 0));
  }

  #swap(a: number, b: number): void {
    for (const arr of [this.#t, this.#seq, this.#slot, this.#value, this.#version] as number[][]) {
      const x = arr[a] ?? 0;
      arr[a] = arr[b] ?? 0;
      arr[b] = x;
    }
  }

  #up(i: number): void {
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.#less(i, p)) return;
      this.#swap(i, p);
      i = p;
    }
  }

  #down(i: number): void {
    const n = this.#t.length;
    for (;;) {
      const l = 2 * i + 1;
      const r = l + 1;
      let m = i;
      if (l < n && this.#less(l, m)) m = l;
      if (r < n && this.#less(r, m)) m = r;
      if (m === i) return;
      this.#swap(i, m);
      i = m;
    }
  }
}

const DEFAULT_MAX_EVENTS = 5_000_000;

/**
 * Simulador digital por eventos. Cada salida de un dispositivo es un conductor de su red;
 * los cambios se propagan con el retardo del dispositivo y un pulso más corto que el
 * retardo se descarta (retardo inercial), como en un circuito real.
 */
export class DigitalSimulator {
  readonly #circuit: DigitalCircuit;
  readonly #netIndex = new Map<string, number>();
  readonly #netValue: Logic[];
  readonly #netDrivers: number[][];
  readonly #fanout: number[][];
  readonly #slots: Slot[] = [];
  /** Índices de slot de cada salida de cada dispositivo (-1 si no está conectada). */
  readonly #deviceSlots: number[][];
  readonly #deviceInputs: number[][];
  readonly #states: DeviceState[];
  readonly #queue = new EventQueue();
  readonly #clockOfSlot = new Map<number, number>();
  #time = 0;
  #events = 0;

  constructor(circuit: DigitalCircuit) {
    this.#circuit = circuit;
    circuit.nets.forEach((n, i) => this.#netIndex.set(n, i));
    this.#netValue = circuit.nets.map(() => LZ);
    this.#netDrivers = circuit.nets.map(() => []);
    this.#fanout = circuit.nets.map(() => []);
    const net = (id: string | null): number => (id === null ? -1 : (this.#netIndex.get(id) ?? -1));
    for (const g of circuit.groundNets) {
      const n = net(g);
      if (n >= 0) this.#addSlot(n, L0);
    }
    this.#deviceInputs = circuit.devices.map((d, di) => {
      const ins = d.inputs.map(net);
      for (const n of ins) if (n >= 0 && !this.#fanout[n]?.includes(di)) this.#fanout[n]?.push(di);
      return ins;
    });
    this.#deviceSlots = circuit.devices.map((d) => d.outputs.map((id) => (net(id) >= 0 ? this.#addSlot(net(id), LZ) : -1)));
    this.#states = circuit.devices.map(initialState);
    circuit.devices.forEach((d, di) => {
      const s = this.#deviceSlots[di]?.[0] ?? -1;
      if (d.model === 'CLOCK' && s >= 0) this.#clockOfSlot.set(s, di);
    });
    for (const n of this.#netDrivers.keys()) this.#netValue[n] = this.#resolve(n);
    // Arranque: los dispositivos con memoria muestran su estado inicial; el resto calcula
    // sus salidas, y todos reaccionarán en cuanto sus entradas tomen valor.
    circuit.devices.forEach((d, di) => {
      const state = this.#states[di];
      if (SEQUENTIAL.has(d.model) && d.model !== 'CLOCK' && state) this.#drive(di, stateOutputs(d, state));
      else this.#evaluate(di);
    });
  }

  get time(): number {
    return this.#time;
  }

  /** Valor actual de una red. */
  value(net: string): Logic {
    const n = this.#netIndex.get(net);
    return n === undefined ? LZ : (this.#netValue[n] ?? LZ);
  }

  /** Cambia el valor de una entrada lógica desde fuera (a partir del instante actual). */
  setSwitch(componentId: string, value: 0 | 1): void {
    const di = this.#circuit.devices.findIndex((d) => d.componentId === componentId && d.model === 'SWITCH');
    const d = this.#circuit.devices[di];
    if (!d) return;
    this.#states[di] = { value, clk: L0 };
    const slot = this.#deviceSlots[di]?.[0] ?? -1;
    if (slot >= 0) this.#schedule(slot, value === 1 ? 1 : 0, this.#time);
  }

  /** Avanza hasta `options.stop` (ns) procesando todos los eventos de ese intervalo. */
  run(options: RunOptions): DigitalResult {
    const maxEvents = options.maxEvents ?? DEFAULT_MAX_EVENTS;
    const record = options.record ?? true;
    const waves: Record<string, Wave> = {};
    if (record) this.#circuit.nets.forEach((id, n) => (waves[id] = { t: [this.#time], v: [this.#netValue[n] ?? LZ] }));
    let truncated = false;
    while (this.#queue.size > 0 && this.#queue.peekTime() <= options.stop) {
      if (this.#events >= maxEvents) {
        truncated = true;
        break;
      }
      this.#step(record ? waves : null);
    }
    const stop = truncated ? this.#time : Math.max(this.#time, options.stop);
    if (!truncated) this.#time = stop;
    const final: Record<string, Logic> = {};
    this.#circuit.nets.forEach((id, n) => (final[id] = this.#netValue[n] ?? LZ));
    const hasClock = this.#circuit.devices.some((d) => d.model === 'CLOCK');
    return { stop, waves, final, events: this.#events, truncated, unsettled: !hasClock && this.#queue.size > 0 };
  }

  /** Procesa todos los eventos del siguiente instante. */
  #step(waves: Record<string, Wave> | null): void {
    const t = this.#queue.peekTime();
    this.#time = t;
    const { touched, applied } = this.#applyInstant(t);
    const devices = new Set<number>();
    for (const n of touched) {
      const v = this.#resolve(n);
      if (v === this.#netValue[n]) continue;
      this.#netValue[n] = v;
      if (waves) record(waves[this.#circuit.nets[n] ?? ''], t, v);
      for (const di of this.#fanout[n] ?? []) devices.add(di);
    }
    for (const di of devices) this.#evaluate(di);
    for (const s of applied) this.#rearmClock(s);
  }

  /** Aplica los eventos vigentes del instante t; devuelve las redes tocadas y los slots aplicados. */
  #applyInstant(t: number): { touched: Set<number>; applied: number[] } {
    const touched = new Set<number>();
    const applied: number[] = [];
    while (this.#queue.size > 0 && this.#queue.peekTime() === t) {
      const e = this.#queue.pop();
      const slot = this.#slots[e.slot];
      if (slot?.version !== e.version) continue; // Cancelado por un cambio posterior.
      this.#events++;
      slot.value = e.value;
      touched.add(slot.net);
      applied.push(e.slot);
    }
    return { touched, applied };
  }

  /** Un reloj se reprograma a sí mismo cada semiperiodo. */
  #rearmClock(slotIndex: number): void {
    const di = this.#clockOfSlot.get(slotIndex);
    if (di === undefined) return;
    const d = this.#circuit.devices[di];
    const state = this.#states[di];
    if (d?.model !== 'CLOCK' || !state) return;
    state.value = 1 - state.value;
    this.#schedule(slotIndex, state.value === 1 ? 1 : 0, this.#time + (d.params.halfPeriod ?? 1));
  }

  #evaluate(di: number): void {
    const d = this.#circuit.devices[di];
    const state = this.#states[di];
    if (!d || !state) return;
    const inputs = (this.#deviceInputs[di] ?? []).map((n, i) => (n < 0 ? unconnectedInput(d.model, i) : (this.#netValue[n] ?? LZ)));
    this.#drive(di, evaluate(d, inputs, state));
  }

  /** Programa los nuevos valores de las salidas de un dispositivo tras su retardo. */
  #drive(di: number, outputs: readonly Logic[]): void {
    const d = this.#circuit.devices[di];
    const slots = this.#deviceSlots[di] ?? [];
    outputs.forEach((v, i) => {
      const s = slots[i] ?? -1;
      if (s >= 0 && d) this.#schedule(s, v, this.#time + d.delay);
    });
  }

  #schedule(slotIndex: number, value: Logic, t: number): void {
    const slot = this.#slots[slotIndex];
    if (!slot || slot.projected === value) return;
    slot.projected = value;
    slot.version++;
    this.#queue.push(t, slotIndex, value, slot.version);
  }

  #addSlot(net: number, value: Logic): number {
    const index = this.#slots.length;
    this.#slots.push({ net, value, projected: value, version: 0 });
    this.#netDrivers[net]?.push(index);
    return index;
  }

  #resolve(n: number): Logic {
    return resolve((this.#netDrivers[n] ?? []).map((s) => this.#slots[s]?.value ?? LZ));
  }
}

/** Añade un cambio a la forma de onda; dos cambios en el mismo instante dejan el último. */
function record(w: Wave | undefined, t: number, v: Logic): void {
  if (!w) return;
  if (w.t.at(-1) === t) w.v[w.v.length - 1] = v;
  else {
    w.t.push(t);
    w.v.push(v);
  }
}
