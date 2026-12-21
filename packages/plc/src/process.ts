import type { PlcProgram } from '@elab/schema';

export type ProcessId = PlcProgram['process'];

/** Mando del operador o sensor conectado a una entrada del PLC. */
export interface ProcessInput {
  readonly address: string;
  /** Índice del bit (%IX0.0 = 0 … %IX1.7 = 15) o de la palabra (%IW0 = 0…). */
  readonly index: number;
  readonly label: string;
  /**
   * button-no: pulsador normalmente abierto (1 mientras se pulsa).
   * button-nc: pulsador normalmente cerrado (0 mientras se pulsa).
   * switch: interruptor que se queda en su posición (1 activado).
   * switch-nc: contacto NC que se queda en su posición, como el de un relé térmico disparado (0 activado).
   * sensor: lo calcula el proceso.
   * analog: palabra que calcula el proceso.
   */
  readonly kind: 'button-no' | 'button-nc' | 'switch' | 'switch-nc' | 'sensor' | 'analog';
}

export interface ProcessOutput {
  readonly address: string;
  readonly index: number;
  readonly label: string;
}

export interface ProcessDefinition {
  readonly id: Exclude<ProcessId, 'none'>;
  readonly name: string;
  readonly description: string;
  readonly inputs: readonly ProcessInput[];
  readonly outputs: readonly ProcessOutput[];
  create(): ProcessModel;
}

/** Estado físico del proceso. Avanza a la vez que el PLC, ciclo a ciclo. */
export interface ProcessModel {
  /** Entradas del PLC a partir de los mandos del operador (por índice de bit) y del estado físico. */
  inputs(operator: ReadonlyMap<number, boolean>): { bits: boolean[]; words: number[] };
  /** Avanza `dtMs` con las salidas del PLC. */
  step(dtMs: number, output: (index: number) => boolean): void;
  /** Magnitudes para dibujar el proceso (nivel, velocidad…). */
  readonly state: Readonly<Record<string, number>>;
}

const bit = (address: string): number => {
  const m = /^%[IQ]X(\d+)\.(\d)$/.exec(address);
  return m ? Number(m[1]) * 8 + Number(m[2]) : -1;
};
const input = (address: string, label: string, kind: ProcessInput['kind']): ProcessInput => ({ address, index: kind === 'analog' ? Number(address.slice(3)) : bit(address), label, kind });
const output = (address: string, label: string): ProcessOutput => ({ address, index: bit(address), label });

/** Bits de entrada de los mandos del operador; los contactos NC valen 1 sin accionar. */
function operatorBits(defs: readonly ProcessInput[], operator: ReadonlyMap<number, boolean>): boolean[] {
  const bits = Array.from({ length: 16 }, () => false);
  for (const d of defs) {
    const pressed = operator.get(d.index) ?? false;
    if (d.kind === 'button-no' || d.kind === 'switch') bits[d.index] = pressed;
    else if (d.kind === 'button-nc' || d.kind === 'switch-nc') bits[d.index] = !pressed;
  }
  return bits;
}

const START_STOP_INPUTS = [input('%IX0.0', 'Marcha (NA)', 'button-no'), input('%IX0.1', 'Paro (NC)', 'button-nc'), input('%IX0.2', 'Disparo del relé térmico (NC)', 'switch-nc')];

/** Motor con contactor: acelera hasta su velocidad nominal en 1 s y se para en 2 s. */
const startStop: ProcessDefinition = {
  id: 'start-stop',
  name: 'Arranque y paro de un motor',
  description: 'Motor trifásico con contactor KM1, pulsadores de marcha (NA) y paro (NC), relé térmico (NC) y pilotos de marcha y avería.',
  inputs: START_STOP_INPUTS,
  outputs: [output('%QX0.0', 'Contactor KM1 (motor)'), output('%QX0.1', 'Piloto de marcha'), output('%QX0.2', 'Piloto de avería')],
  create() {
    const state = { speed: 0, angle: 0 };
    return {
      state,
      inputs: (operator) => ({ bits: operatorBits(START_STOP_INPUTS, operator), words: [0, 0, 0, 0] }),
      step(dt, out) {
        const target = out(0) ? 1 : 0;
        const rate = target > state.speed ? dt / 1000 : dt / 2000;
        state.speed = target > state.speed ? Math.min(target, state.speed + rate) : Math.max(target, state.speed - rate);
        // 1500 rpm a velocidad nominal = 25 vueltas por segundo; se dibuja a 1/10.
        state.angle = (state.angle + state.speed * 2.5 * 360 * (dt / 1000)) % 360;
      },
    };
  },
};

const TRAFFIC_INPUTS = [input('%IX0.0', 'Marcha', 'switch'), input('%IX0.1', 'Pulsador de peatones', 'button-no')];

/** Cruce con semáforo de vehículos y de peatones: solo luces, el tiempo lo lleva el programa. */
const trafficLight: ProcessDefinition = {
  id: 'traffic-light',
  name: 'Semáforo con paso de peatones',
  description: 'Semáforo de vehículos (rojo, ámbar, verde) y de peatones (rojo, verde), con interruptor de marcha y pulsador de peatones.',
  inputs: TRAFFIC_INPUTS,
  outputs: [output('%QX0.0', 'Rojo'), output('%QX0.1', 'Ámbar'), output('%QX0.2', 'Verde'), output('%QX0.3', 'Peatones: rojo'), output('%QX0.4', 'Peatones: verde')],
  create() {
    const state = { conflicts: 0 };
    return {
      state,
      inputs: (operator) => ({ bits: operatorBits(TRAFFIC_INPUTS, operator), words: [0, 0, 0, 0] }),
      step(_dt, out) {
        // Verde de vehículos con verde de peatones a la vez: situación peligrosa que se cuenta.
        if (out(2) && out(4)) state.conflicts++;
      },
    };
  },
};

/** Capacidad del depósito en litros, caudales en l/s. */
const TANK = { capacity: 1000, pumpFlow: 50, valveFlow: 30, low: 0.2, high: 0.8 } as const;
const TANK_INPUTS = [
  input('%IX0.0', 'Marcha (NA)', 'button-no'),
  input('%IX0.1', 'Paro (NC)', 'button-nc'),
  input('%IX0.2', 'Sensor de nivel bajo (20 %)', 'sensor'),
  input('%IX0.3', 'Sensor de nivel alto (80 %)', 'sensor'),
  input('%IX0.4', 'Consumo (válvula manual)', 'switch'),
  input('%IW0', 'Nivel (0–1000 ‰)', 'analog'),
];

/** Depósito con bomba de llenado y válvula de vaciado. */
const tank: ProcessDefinition = {
  id: 'tank',
  name: 'Llenado de un depósito',
  description: `Depósito de ${TANK.capacity} l con bomba de llenado (${TANK.pumpFlow} l/s), válvula de vaciado (${TANK.valveFlow} l/s), sensores de nivel bajo y alto y medida analógica del nivel.`,
  inputs: TANK_INPUTS,
  outputs: [output('%QX0.0', 'Bomba de llenado'), output('%QX0.1', 'Válvula de vaciado'), output('%QX0.2', 'Alarma')],
  create() {
    const state = { level: 0.1, overflow: 0, consumer: 0 };
    return {
      state,
      inputs(operator) {
        const bits = operatorBits(TANK_INPUTS, operator);
        bits[2] = state.level >= TANK.low;
        bits[3] = state.level >= TANK.high;
        state.consumer = bits[4] ? 1 : 0;
        return { bits, words: [Math.round(state.level * 1000), 0, 0, 0] };
      },
      step(dt, out) {
        const s = dt / 1000;
        const inflow = out(0) ? TANK.pumpFlow : 0;
        const outflow = (out(1) ? TANK.valveFlow : 0) + (state.consumer ? TANK.valveFlow / 2 : 0);
        const litres = state.level * TANK.capacity + (inflow - outflow) * s;
        if (litres > TANK.capacity) state.overflow += litres - TANK.capacity;
        state.level = Math.min(1, Math.max(0, litres / TANK.capacity));
      },
    };
  },
};

/** Banda: 1 = longitud completa; velocidad en longitudes por segundo; tiempos en ms. */
const CONVEYOR = { speed: 0.2, end: 0.95, fall: 1.05, spacing: 0.3, pickMs: 1000, slots: 4 } as const;
const CONVEYOR_INPUTS = [input('%IX0.0', 'Marcha (NA)', 'button-no'), input('%IX0.1', 'Paro (NC)', 'button-nc'), input('%IX0.2', 'Sensor de caja al final', 'sensor')];

/**
 * Banda transportadora: un alimentador deja una caja al principio cuando hay sitio; la banda
 * las lleva hasta el final, donde un brazo las recoge si se mantiene activado 1 s con la
 * caja delante. Si la banda sigue en marcha con una caja al final, la caja se cae.
 */
const conveyor: ProcessDefinition = {
  id: 'conveyor',
  name: 'Banda transportadora',
  description: 'Banda con motor, alimentador automático de cajas, sensor de caja al final y brazo de recogida. Las cajas tardan 5 s en recorrer la banda.',
  inputs: CONVEYOR_INPUTS,
  outputs: [output('%QX0.0', 'Motor de la banda'), output('%QX0.1', 'Brazo de recogida'), output('%QX0.2', 'Piloto de lote completo')],
  create() {
    const state: Record<string, number> = { delivered: 0, fallen: 0, arm: 0, offset: 0 };
    for (let i = 0; i < CONVEYOR.slots; i++) state[`box${i}`] = -1;
    const boxes = (): number[] => Array.from({ length: CONVEYOR.slots }, (_, i) => state[`box${i}`] ?? -1);
    const atEnd = (): number => boxes().findIndex((b) => b >= CONVEYOR.end);
    return {
      state,
      inputs(operator) {
        const bits = operatorBits(CONVEYOR_INPUTS, operator);
        bits[2] = atEnd() >= 0;
        return { bits, words: [0, 0, 0, 0] };
      },
      step(dt, out) {
        const s = dt / 1000;
        const running = out(0);
        // Alimentador: deja una caja al principio si hay sitio.
        const list = boxes();
        const free = list.indexOf(-1);
        if (free >= 0 && list.every((b) => b < 0 || b > CONVEYOR.spacing)) state[`box${free}`] = 0;
        if (running) {
          state['offset'] = ((state['offset'] ?? 0) + CONVEYOR.speed * s) % 1;
          for (let i = 0; i < CONVEYOR.slots; i++) {
            const b = state[`box${i}`] ?? -1;
            if (b < 0) continue;
            const next = b + CONVEYOR.speed * s;
            if (next > CONVEYOR.fall) {
              state[`box${i}`] = -1;
              state['fallen'] = (state['fallen'] ?? 0) + 1;
            } else state[`box${i}`] = next;
          }
        }
        // Brazo: recoge la caja del final tras 1 s activado.
        const end = atEnd();
        if (out(1) && end >= 0) {
          state['arm'] = Math.min(1, (state['arm'] ?? 0) + dt / CONVEYOR.pickMs);
          if ((state['arm'] ?? 0) >= 1) {
            state[`box${end}`] = -1;
            state['delivered'] = (state['delivered'] ?? 0) + 1;
            state['arm'] = 0;
          }
        } else state['arm'] = 0;
      },
    };
  },
};

/** Ascensor: posición en pisos (0 a 2), velocidad en pisos por segundo. */
const ELEVATOR = { floors: 3, speed: 0.5, tolerance: 0.02 } as const;
const ELEVATOR_INPUTS = [
  input('%IX0.0', 'Llamada piso 0', 'button-no'),
  input('%IX0.1', 'Llamada piso 1', 'button-no'),
  input('%IX0.2', 'Llamada piso 2', 'button-no'),
  input('%IX0.3', 'Sensor piso 0', 'sensor'),
  input('%IX0.4', 'Sensor piso 1', 'sensor'),
  input('%IX0.5', 'Sensor piso 2', 'sensor'),
];

/**
 * Ascensor de tres pisos: motor de subida y de bajada, sensor de posición en cada piso y
 * puerta. Cuenta las situaciones peligrosas: subir y bajar a la vez, moverse con la puerta
 * abierta o chocar contra los extremos del hueco.
 */
const elevator: ProcessDefinition = {
  id: 'elevator',
  name: 'Ascensor de 3 pisos',
  description: `Cabina que sube y baja a ${ELEVATOR.speed} pisos por segundo, con botones de llamada y sensores de posición en cada piso, y puerta.`,
  inputs: ELEVATOR_INPUTS,
  outputs: [output('%QX0.0', 'Motor: subir'), output('%QX0.1', 'Motor: bajar'), output('%QX0.2', 'Puerta abierta')],
  create() {
    const state = { position: 0, door: 0, faults: 0 };
    return {
      state,
      inputs(operator) {
        const bits = operatorBits(ELEVATOR_INPUTS, operator);
        for (let f = 0; f < ELEVATOR.floors; f++) bits[3 + f] = Math.abs(state.position - f) <= ELEVATOR.tolerance;
        return { bits, words: [Math.round(state.position * 100), 0, 0, 0] };
      },
      step(dt, out) {
        const s = dt / 1000;
        const up = out(0);
        const down = out(1);
        const door = out(2);
        state.door = door ? Math.min(1, state.door + s * 2) : Math.max(0, state.door - s * 2);
        if (up && down) {
          state.faults++;
          return;
        }
        if ((up || down) && state.door > 0) state.faults++;
        const v = up ? ELEVATOR.speed : down ? -ELEVATOR.speed : 0;
        const next = state.position + v * s;
        const top = ELEVATOR.floors - 1;
        if (next > top || next < 0) state.faults++;
        state.position = Math.min(top, Math.max(0, next));
      },
    };
  },
};

export const PROCESSES: ReadonlyMap<string, ProcessDefinition> = new Map([startStop, trafficLight, tank, conveyor, elevator].map((p) => [p.id, p]));
