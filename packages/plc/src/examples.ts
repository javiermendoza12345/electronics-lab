import { LADDER_COLUMNS, type FbdBlock, type FbdWire, type LadderCell, type LadderRung, type PlcProgram, type PlcVariableDecl } from '@elab/schema';

/**
 * Programas de ejemplo de los dos procesos del criterio de salida, escritos en los tres
 * lenguajes. Las pruebas comprueban que los tres dan exactamente las mismas salidas.
 */

const START_STOP_VARS: PlcVariableDecl[] = [
  { name: 'marcha', type: 'BOOL', address: '%IX0.0', comment: 'Pulsador de marcha (NA)' },
  { name: 'paro', type: 'BOOL', address: '%IX0.1', comment: 'Pulsador de paro (NC: vale 1 sin pulsar)' },
  { name: 'termico', type: 'BOOL', address: '%IX0.2', comment: 'Relé térmico (NC: vale 1 sin disparar)' },
  { name: 'motor', type: 'BOOL', address: '%QX0.0', comment: 'Contactor del motor' },
  { name: 'piloto_marcha', type: 'BOOL', address: '%QX0.1', comment: 'Piloto verde' },
  { name: 'piloto_averia', type: 'BOOL', address: '%QX0.2', comment: 'Piloto rojo' },
];

const TRAFFIC_VARS: PlcVariableDecl[] = [
  { name: 'marcha', type: 'BOOL', address: '%IX0.0', comment: 'Interruptor de marcha' },
  { name: 'rojo', type: 'BOOL', address: '%QX0.0' },
  { name: 'ambar', type: 'BOOL', address: '%QX0.1' },
  { name: 'verde', type: 'BOOL', address: '%QX0.2' },
  { name: 'peaton_rojo', type: 'BOOL', address: '%QX0.3' },
  { name: 'peaton_verde', type: 'BOOL', address: '%QX0.4' },
];

const declarations = (vars: readonly PlcVariableDecl[], extra = ''): string =>
  vars.map((v) => `  ${v.name} AT ${v.address ?? ''} : ${v.type};${v.comment ? ` (* ${v.comment} *)` : ''}`).join('\n') + extra;

export const START_STOP_ST = `PROGRAM arranque_paro
VAR
${declarations(START_STOP_VARS)}
END_VAR

(* Enclavamiento: la marcha se mantiene con el propio contacto del motor. *)
motor := (marcha OR motor) AND paro AND termico;
piloto_marcha := motor;
piloto_averia := NOT termico;
END_PROGRAM
`;

export const TRAFFIC_ST = `PROGRAM semaforo
VAR
${declarations(TRAFFIC_VARS, '\n  T1, T2, T3 : TON;')}
END_VAR

(* Verde 5 s, ámbar 2 s y rojo 5 s; al acabar el rojo, T3 reinicia la secuencia. *)
T1(IN := marcha AND NOT T3.Q, PT := T#5s);
T2(IN := T1.Q, PT := T#2s);
T3(IN := T2.Q, PT := T#5s);
verde := marcha AND NOT T1.Q;
ambar := T1.Q AND NOT T2.Q;
rojo := NOT marcha OR T2.Q;
peaton_verde := T2.Q;
peaton_rojo := NOT T2.Q;
END_PROGRAM
`;

// ---- Ladder ----

type Row = (LadderCell | null)[];
const contact = (operand: string, mode: 'no' | 'nc' = 'no'): LadderCell => ({ kind: 'contact', operand, mode });
const coil = (operand: string): LadderCell => ({ kind: 'coil', operand, mode: 'normal' });
const wire: LadderCell = { kind: 'wire' };

/** Fila con las celdas dadas al principio, cable hasta la bobina en la última columna. */
function row(cells: readonly LadderCell[], output: LadderCell | null): Row {
  const r: Row = [...cells];
  while (r.length < LADDER_COLUMNS - 1) r.push(output ? wire : null);
  r.push(output);
  return r;
}

const empty = (): boolean[] => Array.from({ length: LADDER_COLUMNS }, () => false);

function rung(comment: string, rows: Row[], links: [number, number][] = []): LadderRung {
  const l = rows.slice(0, -1).map(empty);
  for (const [r, c] of links) {
    const lr = l[r];
    if (lr) lr[c] = true;
  }
  return { comment, cells: rows, links: l };
}

export const START_STOP_LADDER: LadderRung[] = [
  rung('Marcha con enclavamiento', [row([contact('marcha'), contact('paro'), contact('termico')], coil('motor')), row([contact('motor')], null)], [[0, 1]]),
  rung('Piloto de marcha', [row([contact('motor')], coil('piloto_marcha'))]),
  rung('Piloto de avería', [row([contact('termico', 'nc')], coil('piloto_averia'))]),
];

const ton = (instance: string, preset: string): LadderCell => ({ kind: 'fb', instance, type: 'TON', preset });

export const TRAFFIC_LADDER: LadderRung[] = [
  rung('Verde: 5 s', [row([contact('marcha'), contact('T3.Q', 'nc'), ton('T1', 'T#5s')], null)]),
  rung('Ámbar: 2 s', [row([contact('T1.Q'), ton('T2', 'T#2s')], null)]),
  rung('Rojo: 5 s', [row([contact('T2.Q'), ton('T3', 'T#5s')], null)]),
  rung('Luces de los vehículos', [
    row([contact('marcha'), contact('T1.Q', 'nc')], coil('verde')),
    row([contact('T1.Q'), contact('T2.Q', 'nc')], coil('ambar')),
    row([contact('marcha', 'nc')], coil('rojo')),
    row([contact('T2.Q')], null),
  ], [[2, 1]]),
  rung('Luces de los peatones', [row([contact('T2.Q')], coil('peaton_verde')), row([contact('T2.Q', 'nc')], coil('peaton_rojo'))]),
];

// ---- FBD ----

const blk = (id: string, type: FbdBlock['type'], x: number, y: number, extra: Partial<FbdBlock> = {}): FbdBlock => ({ id, type, x, y, ...extra });
const w = (from: string, fromPin: string, to: string, toPin: string): FbdWire => ({ from: { block: from, pin: fromPin }, to: { block: to, pin: toPin } });

export const START_STOP_FBD: { blocks: FbdBlock[]; wires: FbdWire[] } = {
  blocks: [
    blk('i1', 'input', 1, 1, { operand: 'marcha' }),
    blk('i2', 'input', 1, 4, { operand: 'motor' }),
    blk('or1', 'OR', 11, 1),
    blk('i3', 'input', 11, 8, { operand: 'paro' }),
    blk('and1', 'AND', 21, 3),
    blk('i4', 'input', 21, 10, { operand: 'termico' }),
    blk('and2', 'AND', 31, 5),
    blk('o1', 'output', 41, 5, { operand: 'motor' }),
    blk('i5', 'input', 21, 14, { operand: 'motor' }),
    blk('o2', 'output', 31, 14, { operand: 'piloto_marcha' }),
    blk('i6', 'input', 11, 18, { operand: 'termico' }),
    blk('not1', 'NOT', 21, 18),
    blk('o3', 'output', 31, 18, { operand: 'piloto_averia' }),
  ],
  wires: [
    w('i1', 'OUT', 'or1', 'IN1'),
    w('i2', 'OUT', 'or1', 'IN2'),
    w('or1', 'OUT', 'and1', 'IN1'),
    w('i3', 'OUT', 'and1', 'IN2'),
    w('and1', 'OUT', 'and2', 'IN1'),
    w('i4', 'OUT', 'and2', 'IN2'),
    w('and2', 'OUT', 'o1', 'IN'),
    w('i5', 'OUT', 'o2', 'IN'),
    w('i6', 'OUT', 'not1', 'IN'),
    w('not1', 'OUT', 'o3', 'IN'),
  ],
};

export const TRAFFIC_FBD: { blocks: FbdBlock[]; wires: FbdWire[] } = {
  blocks: [
    blk('m', 'input', 1, 1, { operand: 'marcha' }),
    blk('nt3', 'NOT', 10, 5),
    blk('a1', 'AND', 19, 1),
    blk('t1', 'TON', 28, 1, { instance: 'T1' }),
    blk('p1', 'input', 19, 7, { operand: 'T#5s' }),
    blk('t2', 'TON', 28, 10, { instance: 'T2' }),
    blk('p2', 'input', 19, 12, { operand: 'T#2s' }),
    blk('t3', 'TON', 28, 18, { instance: 'T3' }),
    blk('p3', 'input', 19, 20, { operand: 'T#5s' }),
    blk('nt1', 'NOT', 40, 1),
    blk('a2', 'AND', 49, 1),
    blk('ov', 'output', 58, 1, { operand: 'verde' }),
    blk('nt2', 'NOT', 40, 8),
    blk('a3', 'AND', 49, 8),
    blk('oa', 'output', 58, 8, { operand: 'ambar' }),
    blk('nm', 'NOT', 40, 15),
    blk('o4', 'OR', 49, 15),
    blk('or', 'output', 58, 15, { operand: 'rojo' }),
    blk('opv', 'output', 58, 21, { operand: 'peaton_verde' }),
    blk('nt4', 'NOT', 49, 24),
    blk('opr', 'output', 58, 24, { operand: 'peaton_rojo' }),
  ],
  wires: [
    w('t3', 'Q', 'nt3', 'IN'),
    w('m', 'OUT', 'a1', 'IN1'),
    w('nt3', 'OUT', 'a1', 'IN2'),
    w('a1', 'OUT', 't1', 'IN'),
    w('p1', 'OUT', 't1', 'PT'),
    w('t1', 'Q', 't2', 'IN'),
    w('p2', 'OUT', 't2', 'PT'),
    w('t2', 'Q', 't3', 'IN'),
    w('p3', 'OUT', 't3', 'PT'),
    w('t1', 'Q', 'nt1', 'IN'),
    w('m', 'OUT', 'a2', 'IN1'),
    w('nt1', 'OUT', 'a2', 'IN2'),
    w('a2', 'OUT', 'ov', 'IN'),
    w('t2', 'Q', 'nt2', 'IN'),
    w('t1', 'Q', 'a3', 'IN1'),
    w('nt2', 'OUT', 'a3', 'IN2'),
    w('a3', 'OUT', 'oa', 'IN'),
    w('m', 'OUT', 'nm', 'IN'),
    w('nm', 'OUT', 'o4', 'IN1'),
    w('t2', 'Q', 'o4', 'IN2'),
    w('o4', 'OUT', 'or', 'IN'),
    w('t2', 'Q', 'opv', 'IN'),
    w('t2', 'Q', 'nt4', 'IN'),
    w('nt4', 'OUT', 'opr', 'IN'),
  ],
};

export interface PlcExample {
  readonly id: string;
  readonly name: string;
  readonly process: PlcProgram['process'];
  readonly program: Omit<PlcProgram, 'language' | 'cycleMs'>;
}

export const PLC_EXAMPLES: readonly PlcExample[] = [
  {
    id: 'start-stop',
    name: 'Arranque y paro de un motor',
    process: 'start-stop',
    program: { process: 'start-stop', st: START_STOP_ST, variables: START_STOP_VARS, rungs: START_STOP_LADDER, ...START_STOP_FBD },
  },
  {
    id: 'traffic-light',
    name: 'Semáforo con paso de peatones',
    process: 'traffic-light',
    program: { process: 'traffic-light', st: TRAFFIC_ST, variables: TRAFFIC_VARS, rungs: TRAFFIC_LADDER, ...TRAFFIC_FBD },
  },
];
