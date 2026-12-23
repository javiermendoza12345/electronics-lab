/**
 * Pilas y baterías: tensión en vacío según la carga que queda, capacidad, resistencia interna y
 * corriente que aguantan. Son valores típicos de las hojas de datos a temperatura ambiente y con
 * carga ligera; con mucha corriente o frío, una pila alcalina da bastante menos.
 */
export interface BatteryType {
  /** Pares [carga de 0 a 1, tensión en vacío], de vacía a llena. */
  readonly curve: readonly (readonly [number, number])[];
  /** Capacidad típica (Ah). */
  readonly capacity: number;
  /** Resistencia interna típica (Ω). */
  readonly resistance: number;
  /** Tensión en la que se da por agotada (V). */
  readonly cutoff: number;
  /** Corriente continua que aguanta sin sufrir (A). */
  readonly maxCurrent: number;
  readonly rechargeable: boolean;
}

const ALKALINE_CELL = [[0, 0.8], [0.05, 0.97], [0.1, 1.05], [0.2, 1.13], [0.4, 1.23], [0.6, 1.3], [0.8, 1.4], [0.95, 1.5], [1, 1.58]] as const;
const scaled = (curve: readonly (readonly [number, number])[], cells: number) => curve.map(([s, v]) => [s, v * cells] as const);

export const BATTERY_TYPES: Readonly<Record<string, BatteryType>> = {
  'AA alcalina (1,5 V)': { curve: ALKALINE_CELL, capacity: 2.5, resistance: 0.15, cutoff: 0.9, maxCurrent: 1, rechargeable: false },
  'AAA alcalina (1,5 V)': { curve: ALKALINE_CELL, capacity: 1.1, resistance: 0.25, cutoff: 0.9, maxCurrent: 0.5, rechargeable: false },
  'Pila de 9 V': { curve: scaled(ALKALINE_CELL, 6), capacity: 0.55, resistance: 1.7, cutoff: 5.4, maxCurrent: 0.3, rechargeable: false },
  'Botón CR2032 (3 V)': { curve: [[0, 2], [0.05, 2.5], [0.1, 2.7], [0.2, 2.85], [0.5, 2.95], [0.95, 3], [1, 3.2]], capacity: 0.225, resistance: 15, cutoff: 2, maxCurrent: 0.015, rechargeable: false },
  'AA NiMH (1,2 V)': { curve: [[0, 0.95], [0.05, 1.1], [0.1, 1.17], [0.2, 1.22], [0.5, 1.26], [0.8, 1.29], [0.95, 1.34], [1, 1.42]], capacity: 2, resistance: 0.03, cutoff: 1, maxCurrent: 4, rechargeable: true },
  'Li-ion 18650 (3,7 V)': {
    curve: [[0, 3], [0.05, 3.35], [0.1, 3.5], [0.2, 3.62], [0.3, 3.69], [0.4, 3.73], [0.5, 3.77], [0.6, 3.82], [0.7, 3.89], [0.8, 3.97], [0.9, 4.06], [1, 4.2]],
    capacity: 2.6, resistance: 0.05, cutoff: 3, maxCurrent: 5, rechargeable: true,
  },
  'Plomo-ácido (12 V)': { curve: [[0, 10.5], [0.1, 11.4], [0.2, 11.66], [0.4, 11.96], [0.6, 12.24], [0.8, 12.5], [1, 12.73]], capacity: 7, resistance: 0.025, cutoff: 10.5, maxCurrent: 7, rechargeable: true },
};

/** Al quedarse sin carga la tensión se desploma: a esta carga (por debajo de 0) ya es nula. */
const DEAD = -0.02;

/** Curva para el simulador: la de la pila, `cells` en serie, y el desplome al vaciarse. */
export const dischargeCurve = (type: BatteryType, cells: number): readonly (readonly [number, number])[] => [[DEAD, 0], ...scaled(type.curve, cells)];
