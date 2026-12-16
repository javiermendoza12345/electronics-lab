import { describe, expect, it } from 'vitest';
import { PlcRuntime, compileSt } from './index.js';

/**
 * Un bloque de función con su entrada en %IX0.0 (y %IX0.1 para el reset o la carga) y su
 * salida Q en %QX0.0; devuelve la salida y el valor (ET o CV) ciclo a ciclo.
 */
function harness(decl: string, call: string, value: string, q = 'Q') {
  const p = compileSt(`PROGRAM fb\nVAR\n b : ${decl};\n v : DINT;\nEND_VAR\n${call}\n%QX0.0 := b.${q};\nv := ${value};\nEND_PROGRAM`);
  const rt = new PlcRuntime(p, { cycleMs: 100 });
  const slot = p.variables.find((x) => x.name === 'v')?.slot ?? -1;
  /** Ejecuta un ciclo con esas entradas y devuelve [Q, valor]. */
  return (in0: boolean, in1 = false): [number, number] => {
    rt.setInput(0, in0);
    rt.setInput(1, in1);
    rt.scan();
    return [rt.output(0) ? 1 : 0, rt.read(slot)];
  };
}

const sequence = (step: (a: boolean, b?: boolean) => [number, number], inputs: readonly (readonly [boolean, boolean?])[]): string =>
  inputs.map(([a, b]) => step(a, b ?? false).join(':')).join(' ');

describe('temporizadores IEC 61131-3 (ciclo de 100 ms)', () => {
  const on = [true] as const;
  const off = [false] as const;

  it('TON: Q sube cuando IN lleva PT a 1 y cae con IN', () => {
    const step = harness('TON', 'b(IN := %IX0.0, PT := T#300ms);', 'TIME_TO_DINT(b.ET)');
    expect(sequence(step, [off, on, on, on, on, on, off, on])).toBe('0:0 0:0 0:100 0:200 1:300 1:300 0:0 0:0');
  });

  it('TON: un pulso más corto que PT no llega a la salida', () => {
    const step = harness('TON', 'b(IN := %IX0.0, PT := T#300ms);', 'TIME_TO_DINT(b.ET)');
    expect(sequence(step, [on, on, off, on, on, on, on])).toBe('0:0 0:100 0:0 0:0 0:100 0:200 1:300');
  });

  it('TOF: Q sigue a 1 durante PT después de bajar IN', () => {
    const step = harness('TOF', 'b(IN := %IX0.0, PT := T#200ms);', 'TIME_TO_DINT(b.ET)');
    expect(sequence(step, [off, on, off, off, off, off, on, off, on])).toBe('0:0 1:0 1:0 1:100 0:200 0:200 1:0 1:0 1:0');
  });

  it('TP: impulso de PT que no se redispara mientras dura', () => {
    const step = harness('TP', 'b(IN := %IX0.0, PT := T#300ms);', 'TIME_TO_DINT(b.ET)');
    expect(sequence(step, [on, off, on, off, off, off, on, on, on, on, off])).toBe('1:0 1:100 1:200 0:300 0:0 0:0 1:0 1:100 1:200 0:300 0:0');
  });
});

describe('contadores y biestables', () => {
  it('CTU: cuenta flancos de subida de CU, R pone a 0 y Q con CV ≥ PV', () => {
    const step = harness('CTU', 'b(CU := %IX0.0, R := %IX0.1, PV := 3);', 'b.CV');
    const t = true;
    const f = false;
    const inputs: [boolean, boolean][] = [[t, f], [t, f], [f, f], [t, f], [f, f], [t, f], [t, f], [f, t], [t, f]];
    expect(sequence(step, inputs)).toBe('0:1 0:1 0:1 0:2 0:2 1:3 1:3 0:0 0:1');
  });

  it('CTD: LD carga PV y CD resta hasta Q con CV ≤ 0', () => {
    const step = harness('CTD', 'b(CD := %IX0.0, LD := %IX0.1, PV := 2);', 'b.CV');
    const inputs: [boolean, boolean][] = [[false, true], [true, false], [false, false], [true, false], [false, false], [true, false]];
    expect(sequence(step, inputs)).toBe('0:2 0:1 0:1 1:0 1:0 1:-1');
  });

  it('R_TRIG y F_TRIG dan un ciclo en cada flanco', () => {
    const rise = harness('R_TRIG', 'b(CLK := %IX0.0);', '0');
    expect(sequence(rise, [[false], [true], [true], [false], [true]])).toBe('0:0 1:0 0:0 0:0 1:0');
    const fall = harness('F_TRIG', 'b(CLK := %IX0.0);', '0');
    expect(sequence(fall, [[true], [false], [false], [true], [false]])).toBe('0:0 1:0 0:0 0:0 1:0');
  });

  it('SR prioriza la activación y RS la desactivación', () => {
    const sr = harness('SR', 'b(S1 := %IX0.0, R := %IX0.1);', '0', 'Q1');
    const rs = harness('RS', 'b(S := %IX0.0, R1 := %IX0.1);', '0', 'Q1');
    // Con S y R a la vez, SR queda a 1 y RS a 0.
    const ins: [boolean, boolean][] = [[true, false], [false, false], [true, true], [false, true], [false, false]];
    expect(sequence(sr, ins).replaceAll(':0', '')).toBe('1 1 1 0 0');
    expect(sequence(rs, ins).replaceAll(':0', '')).toBe('1 1 0 0 0');
  });
});
