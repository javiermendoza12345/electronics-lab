/**
 * Circuitos integrados reales de las piezas lógicas del simulador: qué chip se compra y a
 * qué patilla va cada pin de cada una de sus unidades (hojas de datos de las series 74HC y
 * CD4000; todas trabajan a 5 V).
 */
export interface LogicChip {
  readonly name: string;
  readonly pins: number;
  readonly vcc: number;
  readonly gnd: number;
  /** Patilla de cada pin del símbolo, por unidad. Un pin puede ir a varias patillas. */
  readonly units: readonly Readonly<Record<string, readonly number[]>>[];
  /** Entradas que van fijas a 0 V en cada unidad usada. */
  readonly tied?: readonly (readonly number[])[];
  /** Entradas del símbolo que sin conectar valen 1 (las demás se llevan a 0 V). */
  readonly pullUp?: readonly string[];
}

const gate = (a: number, b: number, y: number) => ({ A: [a], B: [b], Y: [y] });
const QUAD = [gate(1, 2, 3), gate(4, 5, 6), gate(9, 10, 8), gate(12, 13, 11)];
const quad = (name: string, units = QUAD): LogicChip => ({ name, pins: 14, vcc: 14, gnd: 7, units });

const DUAL_D = [
  { D: [5], CLK: [3], S: [6], R: [4], Q: [1], QN: [2] },
  { D: [9], CLK: [11], S: [8], R: [10], Q: [13], QN: [12] },
];
const DUAL_JK = [
  { J: [6], K: [5], CLK: [3], S: [7], R: [4], Q: [1], QN: [2] },
  { J: [10], K: [11], CLK: [13], S: [9], R: [12], Q: [15], QN: [14] },
];

export const LOGIC_CHIPS: Readonly<Record<string, LogicChip>> = {
  'logic.and': quad('74HC08'),
  'logic.or': quad('74HC32'),
  'logic.nand': quad('74HC00'),
  'logic.xor': quad('74HC86'),
  'logic.nor': quad('74HC02', [gate(2, 3, 1), gate(5, 6, 4), gate(8, 9, 10), gate(11, 12, 13)]),
  'logic.xnor': quad('74HC7266', [gate(1, 2, 3), gate(5, 6, 4), gate(8, 9, 10), gate(12, 13, 11)]),
  'logic.not': { name: '74HC04', pins: 14, vcc: 14, gnd: 7, units: [[1, 2], [3, 4], [5, 6], [9, 8], [11, 10], [13, 12]].map(([a = 0, y = 0]) => ({ A: [a], Y: [y] })) },
  'logic.d-flipflop': { name: 'CD4013', pins: 14, vcc: 14, gnd: 7, units: DUAL_D },
  // Biestable SR: medio 4013 con D y CLK a 0 V, usando solo sus entradas S y R.
  'logic.sr-latch': { name: 'CD4013', pins: 14, vcc: 14, gnd: 7, units: DUAL_D.map(({ S, R, Q, QN }) => ({ S, R, Q, QN })), tied: DUAL_D.map(({ D, CLK }) => [...D, ...CLK]) },
  'logic.jk-flipflop': { name: 'CD4027', pins: 16, vcc: 16, gnd: 8, units: DUAL_JK },
  // Biestable T: un JK con J y K unidas.
  'logic.t-flipflop': { name: 'CD4027', pins: 16, vcc: 16, gnd: 8, units: DUAL_JK.map(({ J, K, ...rest }) => ({ T: [...J, ...K], ...rest })) },
  'logic.counter-4bit': {
    name: 'CD4520',
    pins: 16,
    vcc: 16,
    gnd: 8,
    units: [
      { CLK: [1], EN: [2], CLR: [7], Q0: [3], Q1: [4], Q2: [5], Q3: [6] },
      { CLK: [9], EN: [10], CLR: [15], Q0: [11], Q1: [12], Q2: [13], Q3: [14] },
    ],
    pullUp: ['EN'],
  },
};
