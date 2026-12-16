import { describe, expect, it } from 'vitest';
import { PlcCompileError, PlcRuntime, PlcRuntimeError, compileSt, parseDuration, type CompiledProgram } from './index.js';

/** Programa de una sola sección: VAR … END_VAR + cuerpo. */
const prog = (vars: string, body: string): string => `PROGRAM prueba\nVAR\n${vars}\nEND_VAR\n${body}\nEND_PROGRAM`;

function run(source: string, scans = 1, cycleMs = 10): { rt: PlcRuntime; p: CompiledProgram; v: (name: string) => number } {
  const p = compileSt(source);
  const rt = new PlcRuntime(p, { cycleMs });
  rt.run(scans);
  const v = (name: string) => {
    const x = p.variables.find((y) => y.name.toLowerCase() === name.toLowerCase());
    if (!x) throw new Error(`sin variable ${name}`);
    return rt.read(x.slot);
  };
  return { rt, p, v };
}

function compileError(source: string): string {
  try {
    compileSt(source);
  } catch (e) {
    if (e instanceof PlcCompileError) return e.message;
    throw e;
  }
  throw new Error('compiló sin errores');
}

describe('Texto Estructurado: expresiones y sentencias', () => {
  it('literales de tiempo', () => {
    expect(parseDuration('1m30s')).toBe(90_000);
    expect(parseDuration('2.5s')).toBe(2500);
    expect(parseDuration('1h2m3s4ms')).toBe(3_723_004);
    expect(parseDuration('5x')).toBeNull();
  });

  it('aritmética entera con desbordamiento de INT y precedencia', () => {
    const { v } = run(prog('a : INT := 32767; b : INT; c : DINT; d : REAL; e : INT;', 'a := a + 1; b := 2 + 3 * 4 - 10 / 3; c := 100000 * 3; d := 7 / 2.0; e := -7 MOD 3;'));
    expect(v('a')).toBe(-32768);
    expect(v('b')).toBe(11);
    expect(v('c')).toBe(300000);
    expect(v('d')).toBe(3.5);
    expect(v('e')).toBe(-1);
  });

  it('lógica booleana con AND, OR, XOR, NOT y comparaciones', () => {
    const { v } = run(prog('x : BOOL := TRUE; y : BOOL; r1, r2, r3 : BOOL;', 'r1 := x AND NOT y; r2 := x XOR TRUE OR y; r3 := (3 > 2) & (2 <> 2 OR 1 <= 1);'));
    expect([v('r1'), v('r2'), v('r3')]).toEqual([1, 0, 1]);
  });

  it('IF/ELSIF/ELSE, CASE con rangos y listas, FOR con BY, WHILE, REPEAT y EXIT', () => {
    const { v } = run(
      prog(
        'n : INT := 5; clase : INT; i, suma, pares, w, r : INT;',
        `IF n < 0 THEN clase := -1; ELSIF n = 0 THEN clase := 0; ELSE clase := 1; END_IF;
         CASE n OF 1, 2: r := 10; 3..6: r := 20; ELSE r := 30; END_CASE;
         FOR i := 1 TO 10 DO suma := suma + i; END_FOR;
         FOR i := 10 TO 1 BY -2 DO pares := pares + 1; END_FOR;
         WHILE TRUE DO w := w + 1; IF w >= 7 THEN EXIT; END_IF; END_WHILE;
         REPEAT n := n - 1; UNTIL n <= 0 END_REPEAT;`,
      ),
    );
    expect([v('clase'), v('r'), v('suma'), v('pares'), v('w'), v('n')]).toEqual([1, 20, 55, 5, 7, 0]);
  });

  it('funciones estándar y conversiones', () => {
    const { v } = run(prog('a : INT; b : REAL; c : INT; d : BOOL; e : DINT;', 'a := ABS(-4) + MAX(1, 9, 3) + LIMIT(0, 50, 10); b := INT_TO_REAL(a) / 4.0; c := REAL_TO_INT(2.6); d := SEL(TRUE, FALSE, TRUE); e := TRUNC(-3.9);'));
    expect([v('a'), v('b'), v('c'), v('d'), v('e')]).toEqual([23, 5.75, 3, 1, -3]);
  });

  it('RETURN termina el ciclo', () => {
    const { v } = run(prog('a : INT;', 'a := 1; RETURN; a := 2;'));
    expect(v('a')).toBe(1);
  });
});

describe('Texto Estructurado: errores de compilación con su línea', () => {
  it.each([
    [prog('a : INT;', 'a := TRUE;'), 'Línea 5: No se puede asignar un BOOL a «a», que es INT.'],
    [prog('a : INT; b : DINT;', 'a := b;'), 'Usa DINT_TO_INT'],
    [prog('t : TIME;', 't := 500;'), 'T#500ms'],
    [prog('', 'x := 1;'), '«x» no está declarada'],
    [prog('a : BOOL;', 'IF 1 THEN a := TRUE; END_IF;'), 'La condición del IF tiene que ser BOOL'],
    [prog('e AT %IX0.0 : BOOL;', 'e := TRUE;'), 'solo se puede leer'],
    [prog('', '%IX0.0 := TRUE;'), 'es una entrada'],
    [prog('q AT %QX5.0 : BOOL;', ''), 'fuera de rango'],
    [prog('t1 : TON;', 't1.Q := TRUE;'), 'llama al bloque'],
    [prog('t1 : TON;', 't1(IN := TRUE, XX := 1);'), 'TON no tiene el parámetro «XX»'],
    [prog('a : INT;', 'EXIT;'), 'dentro de un bucle'],
    [prog('a : INT;', 'a := 1'), 'Se esperaba «;»'],
    [prog('a : INT;', 'FOR a := 1 TO 3 BY 0 DO END_FOR;'), 'BY no puede ser 0'],
    ['PROGRAM p\nVAR\n a : INT;\n(* sin cerrar', 'sin cerrar'],
  ])('%#', (source, message) => {
    expect(compileError(source)).toContain(message);
  });

  it('reúne los errores de varias sentencias', () => {
    const msg = compileError(prog('a : INT;', 'a := TRUE;\nb := 1;'));
    expect(msg).toContain('Línea 5');
    expect(msg).toContain('Línea 6');
  });
});

describe('Texto Estructurado: ejecución segura', () => {
  it('el perro guardián detiene un bucle sin fin y dice la línea', () => {
    const p = compileSt(prog('a : INT;', 'WHILE TRUE DO\n a := a + 1;\nEND_WHILE;'));
    const rt = new PlcRuntime(p, { cycleMs: 10, watchdog: 10_000 });
    expect(() => rt.scan()).toThrow(PlcRuntimeError);
    expect(() => rt.scan()).toThrow(/^Línea 5: el ciclo superó 10.000 instrucciones \(perro guardián\)/);
  });

  it('la división entera por cero es un fallo de ejecución', () => {
    const p = compileSt(prog('a, b : INT;', 'a := 10 / b;'));
    expect(() => new PlcRuntime(p, { cycleMs: 10 }).scan()).toThrow('Línea 5: división por cero.');
  });

  it('un FOR hasta el máximo de INT termina', () => {
    const { v } = run(prog('i : INT; n : DINT;', 'FOR i := 32760 TO 32767 DO n := n + 1; END_FOR;'));
    expect(v('n')).toBe(8);
  });
});
