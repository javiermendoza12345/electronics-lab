import { LADDER_COLUMNS, type LadderCell, type LadderRung, type PlcVariableDecl } from '@elab/schema';
import { describe, expect, it } from 'vitest';
import {
  PROCESSES,
  PlcCompileError,
  PlcRuntime,
  START_STOP_FBD,
  START_STOP_LADDER,
  START_STOP_ST,
  TRAFFIC_FBD,
  TRAFFIC_LADDER,
  TRAFFIC_ST,
  compileFbd,
  compileLadder,
  compileSt,
  type CompiledProgram,
} from './index.js';

const START_STOP_VARS: PlcVariableDecl[] = [
  { name: 'marcha', type: 'BOOL', address: '%IX0.0' },
  { name: 'paro', type: 'BOOL', address: '%IX0.1' },
  { name: 'termico', type: 'BOOL', address: '%IX0.2' },
  { name: 'motor', type: 'BOOL', address: '%QX0.0' },
  { name: 'piloto_marcha', type: 'BOOL', address: '%QX0.1' },
  { name: 'piloto_averia', type: 'BOOL', address: '%QX0.2' },
];
const TRAFFIC_VARS: PlcVariableDecl[] = [
  { name: 'marcha', type: 'BOOL', address: '%IX0.0' },
  { name: 'rojo', type: 'BOOL', address: '%QX0.0' },
  { name: 'ambar', type: 'BOOL', address: '%QX0.1' },
  { name: 'verde', type: 'BOOL', address: '%QX0.2' },
  { name: 'peaton_rojo', type: 'BOOL', address: '%QX0.3' },
  { name: 'peaton_verde', type: 'BOOL', address: '%QX0.4' },
];

/** Las tres versiones (ST, Ladder, FBD) de un mismo programa. */
function versions(st: string, vars: PlcVariableDecl[], rungs: LadderRung[], fbd: typeof START_STOP_FBD): [string, CompiledProgram][] {
  return [
    ['ST', compileSt(st)],
    ['Ladder', compileLadder(vars, rungs).program],
    ['FBD', compileFbd(vars, fbd.blocks, fbd.wires).program],
  ];
}

/** Ejecuta el proceso con el PLC durante `ms` y devuelve las salidas al final de cada ciclo, compactadas por tramos. */
function trace(program: CompiledProgram, processId: string, script: (t: number) => Map<number, boolean>, ms: number, cycleMs = 10): string[] {
  const def = PROCESSES.get(processId);
  if (!def) throw new Error(processId);
  const proc = def.create();
  const rt = new PlcRuntime(program, { cycleMs });
  const out: string[] = [];
  let last = -1;
  while (rt.time < ms) {
    const t = rt.time;
    const io = proc.inputs(script(t));
    io.bits.forEach((b, i) => rt.setInput(i, b));
    rt.scan();
    proc.step(cycleMs, (i) => rt.output(i));
    const mask = rt.outputMask();
    if (mask !== last) out.push(`${t}:${mask.toString(2).padStart(5, '0')}`);
    last = mask;
  }
  return out;
}

const pressedDuring = (index: number, from: number, to: number) => (t: number) => t >= from && t < to ? [[index, true] as [number, boolean]] : [];
const operator = (...parts: ((t: number) => [number, boolean][])[]) => (t: number) => new Map(parts.flatMap((p) => p(t)));

describe('criterio de salida de la Fase 6: arranque-paro', () => {
  // Marcha pulsada de 100 a 200 ms; paro de 1000 a 1100; marcha otra vez a 1500; disparo del térmico a 2000.
  const script = operator(pressedDuring(0, 100, 200), pressedDuring(1, 1000, 1100), pressedDuring(0, 1500, 1550), pressedDuring(2, 2000, 3000));
  const expected = [
    '0:00000', // parado
    '100:00011', // marcha: KM1 y piloto verde, enclavado al soltar
    '1000:00000', // paro
    '1500:00011', // marcha
    '2000:00100', // térmico: motor parado y piloto de avería
    '3000:00000', // térmico rearmado: el motor no arranca solo
  ];

  it.each(versions(START_STOP_ST, START_STOP_VARS, START_STOP_LADDER, START_STOP_FBD))('%s', (_lang, program) => {
    expect(trace(program, 'start-stop', script, 4000)).toEqual(expected);
  });

  it('el motor acelera mientras el contactor está cerrado', () => {
    const def = PROCESSES.get('start-stop');
    const proc = def?.create();
    proc?.step(500, () => true);
    expect(proc?.state['speed']).toBeCloseTo(0.5);
    proc?.step(1000, () => false);
    expect(proc?.state['speed']).toBe(0);
  });
});

describe('criterio de salida de la Fase 6: semáforo', () => {
  // Marcha de 0 a 25 s; después se apaga.
  const script = operator((t) => (t < 25_000 ? [[0, true]] : []));
  // bits: peatón verde, peatón rojo, verde, ámbar, rojo
  const expected = [
    '0:01100', // verde + peatón rojo
    '5000:01010', // ámbar
    '7000:10001', // rojo + peatón verde
    // T3.Q sube a los 12 000 ms; en el ciclo siguiente reinicia T1, T2 y T3 (verde), y en
    // el otro T1 vuelve a contar: cada vuelta dura 12 s más dos ciclos.
    '12010:01100',
    '17020:01010',
    '19020:10001',
    '24030:01100',
    '25000:01001', // sin marcha: rojo
  ];

  it.each(versions(TRAFFIC_ST, TRAFFIC_VARS, TRAFFIC_LADDER, TRAFFIC_FBD))('%s', (_lang, program) => {
    const t = trace(program, 'traffic-light', script, 26_000);
    expect(t).toEqual(expected);
  });

  it('es determinista: dos ejecuciones dan el mismo resultado ciclo a ciclo', () => {
    const p = compileSt(TRAFFIC_ST);
    expect(trace(p, 'traffic-light', script, 30_000, 7)).toEqual(trace(p, 'traffic-light', script, 30_000, 7));
  });

  it('nunca da verde a la vez a vehículos y peatones', () => {
    const proc = PROCESSES.get('traffic-light')?.create();
    const rt = new PlcRuntime(compileSt(TRAFFIC_ST), { cycleMs: 10 });
    rt.setInput(0, true);
    for (let i = 0; i < 6000; i++) {
      rt.scan();
      proc?.step(10, (k) => rt.output(k));
    }
    expect(proc?.state['conflicts']).toBe(0);
  });
});

describe('depósito', () => {
  it('llena con la bomba hasta el sensor alto y mide el nivel en %IW0', () => {
    const p = compileSt(`PROGRAM deposito
VAR bajo AT %IX0.2 : BOOL; alto AT %IX0.3 : BOOL; nivel AT %IW0 : INT; bomba AT %QX0.0 : BOOL; maximo : INT; END_VAR
IF NOT bajo THEN bomba := TRUE; ELSIF alto THEN bomba := FALSE; END_IF;
maximo := MAX(maximo, nivel);
END_PROGRAM`);
    const proc = PROCESSES.get('tank')?.create();
    const rt = new PlcRuntime(p, { cycleMs: 100 });
    for (let i = 0; i < 400; i++) {
      const io = proc?.inputs(new Map());
      io?.bits.forEach((b, k) => rt.setInput(k, b));
      io?.words.forEach((w, k) => rt.setInputWord(k, w));
      rt.scan();
      proc?.step(100, (k) => rt.output(k));
    }
    const maximo = rt.read(p.variables.find((v) => v.name === 'maximo')?.slot ?? -1);
    expect(maximo).toBeGreaterThanOrEqual(800);
    expect(maximo).toBeLessThan(810);
    expect(proc?.state['overflow']).toBe(0);
  });
});

describe('Ladder y FBD: errores en la celda o el bloque', () => {
  const cells = (...row: (LadderCell | null)[]) => [[...row, ...Array.from({ length: LADDER_COLUMNS - row.length }, () => null)]];
  const diag = (fn: () => unknown) => {
    try {
      fn();
    } catch (e) {
      if (e instanceof PlcCompileError) return e.diagnostics;
      throw e;
    }
    return [];
  };

  it('Ladder señala la celda con la variable que falta', () => {
    const d = diag(() => compileLadder([], [{ comment: '', cells: cells({ kind: 'contact', operand: 'x', mode: 'no' }, { kind: 'coil', operand: '%QX0.0', mode: 'normal' }), links: [] }]));
    expect(d).toEqual([{ message: '«x» no está declarada.', element: '1:1:1' }]);
  });

  it('Ladder: bobinas Set/Reset y contacto de flanco', () => {
    const vars: PlcVariableDecl[] = [{ name: 'b', type: 'BOOL', address: '%IX0.0' }];
    const rungs: LadderRung[] = [
      { comment: '', cells: cells({ kind: 'contact', operand: 'b', mode: 'p' }, { kind: 'fb', instance: 'C1', type: 'CTU', preset: '3', reset: '%IX0.1' }, { kind: 'coil', operand: '%QX0.0', mode: 'set' }), links: [] },
      { comment: '', cells: cells({ kind: 'contact', operand: '%IX0.1', mode: 'no' }, { kind: 'coil', operand: '%QX0.0', mode: 'reset' }), links: [] },
    ];
    const rt = new PlcRuntime(compileLadder(vars, rungs).program, { cycleMs: 10 });
    const outs: number[] = [];
    for (const [b, r] of [[1, 0], [1, 0], [0, 0], [1, 0], [0, 0], [1, 0], [0, 0], [0, 1], [0, 0]]) {
      rt.setInput(0, b === 1);
      rt.setInput(1, r === 1);
      rt.scan();
      outs.push(rt.output(0) ? 1 : 0);
    }
    // Tres flancos (el segundo ciclo con b mantenido no cuenta) activan la salida; %IX0.1 pone a 0 el contador y la salida.
    expect(outs).toEqual([0, 0, 0, 0, 0, 1, 1, 0, 0]);
  });

  it('FBD señala la entrada sin conectar y la realimentación sin memoria', () => {
    const d1 = diag(() => compileFbd([], [{ id: 'a', type: 'AND', x: 0, y: 0 }, { id: 'o', type: 'output', x: 9, y: 0, operand: '%QX0.0' }], [{ from: { block: 'a', pin: 'OUT' }, to: { block: 'o', pin: 'IN' } }]));
    expect(d1).toEqual([{ message: 'La entrada IN1 de AND no está conectada.', element: 'b:a' }]);
    const loop = compileFbdLoop();
    expect(loop[0]?.message).toContain('Realimentación');
  });
});

function compileFbdLoop() {
  try {
    compileFbd(
      [],
      [
        { id: 'n', type: 'NOT', x: 0, y: 0 },
        { id: 'o', type: 'output', x: 9, y: 0, operand: '%QX0.0' },
      ],
      [
        { from: { block: 'n', pin: 'OUT' }, to: { block: 'n', pin: 'IN' } },
        { from: { block: 'n', pin: 'OUT' }, to: { block: 'o', pin: 'IN' } },
      ],
    );
  } catch (e) {
    if (e instanceof PlcCompileError) return e.diagnostics;
    throw e;
  }
  return [];
}
