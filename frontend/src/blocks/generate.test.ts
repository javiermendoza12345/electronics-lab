import { BOARDS, ArduinoSimulation, parseIntelHex, type BoardSpec } from '@elab/arduino';
import { EmscriptenToolHost, Sysroot, compileSketch, type EmscriptenFactory } from '@elab/arduino/compiler';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { circuitOf, serialText, type Part, type Wire } from '../../../packages/arduino/src/test-kit';
import { blocksExamples } from './examples';
import { generateSketch } from './generate';
import { identifier } from './names';
import { EMPTY_WORKSPACE, LOOP_BLOCK, SETUP_BLOCK, parseBlocks, type BlockLink, type BlockState, type BlockVariable, type WorkspaceState } from './state';
import { toolboxBlocks } from './toolbox';

/** Los bloques se traducen a C++, el avr-gcc del navegador lo compila y el simulador lo ejecuta. */

const DIST = new URL('../../public/engines/avr-gcc/', import.meta.url);
const host = new EmscriptenToolHost(async (tool) => {
  const mod = (await import(new URL(`${tool}.mjs`, DIST).href)) as { default: EmscriptenFactory };
  return { factory: mod.default, wasm: await WebAssembly.compile(gunzipSync(readFileSync(new URL(`${tool}.wasm.gzip`, DIST)))) };
});
const asset = (name: string) => gunzipSync(readFileSync(new URL(name, DIST)));
const sysroot = Sysroot.fromTar(asset('sysroot.tar.gzip'));
const SYSROOTS = { atmega328p: sysroot, attiny85: sysroot.extend(asset('sysroot-attiny85.tar.gzip')) };
const UNO = BOARDS['uno'] as BoardSpec;
const TINY = BOARDS['attiny85'] as BoardSpec;

async function compile(code: string, board = UNO): Promise<string> {
  const target = board.mcu === 'attiny85' ? 'attiny85' : 'atmega328p';
  const r = await compileSketch(code, host, SYSROOTS[target], { target });
  if (!r.ok) throw new Error(`${r.log}\n${code}`);
  return r.hex;
}

async function run(state: WorkspaceState, parts: Part[] = [], wires: Wire[] = []): Promise<ArduinoSimulation> {
  const hex = await compile(generateSketch(state).code);
  return new ArduinoSimulation(circuitOf([['u', 'board.arduino-uno'], ...parts], wires), new Map([['u', parseIntelHex(hex, UNO.flashBytes)]]));
}

const n = (NUM: number): BlockState => ({ type: 'math_number', fields: { NUM } });
const v = (id: string): BlockState => ({ type: 'variables_get', fields: { VAR: { id } } });
const op = (OP: string, A: BlockState, B: BlockState): BlockState => ({ type: 'math_arithmetic', fields: { OP }, inputs: { A: { block: A }, B: { block: B } } });
const set = (id: string, value: BlockState): BlockState => ({ type: 'variables_set', fields: { VAR: { id } }, inputs: { VALUE: { block: value } } });
const print = (value: BlockState): BlockState => ({ type: 'elab_serial_print', fields: { END: 'NEWLINE' }, inputs: { TEXT: { block: value } } });
const link = (blocks: readonly BlockState[]): BlockLink => {
  const block = blocks.reduceRight<BlockState | undefined>((next, x) => (next ? { ...x, next: { block: next } } : x), undefined);
  return block ? { block } : {};
};
const program = (setup: BlockState[], loop: BlockState[] = [], variables: BlockVariable[] = [], more: BlockState[] = []): WorkspaceState => ({
  blocks: { blocks: [{ type: SETUP_BLOCK, inputs: { DO: link(setup) } }, { type: LOOP_BLOCK, inputs: { DO: link(loop) } }, ...more] },
  variables,
});
const analog: BlockState = { type: 'elab_analog_read', fields: { PIN: 'A0' } };

describe('código generado', () => {
  it('el programa vacío es un sketch vacío', () => {
    expect(generateSketch(EMPTY_WORKSPACE).code).toBe('// Programa hecho con bloques en Electronics Lab.\n\nvoid setup() {\n}\n\nvoid loop() {\n}\n');
  });

  it('el parpadeo es el que escribiría una persona', () => {
    const code = generateSketch(blocksExamples(UNO)[0]!.workspace).code;
    expect(code).toContain('void setup() {\n  pinMode(13, OUTPUT);\n}');
    expect(code).toContain('void loop() {\n  digitalWrite(13, HIGH);\n  delay(1000);\n  digitalWrite(13, LOW);\n  delay(1000);\n}');
  });

  it('deduce el tipo de cada variable, también a través de otra', () => {
    const vars = [{ id: 'a', name: 'Cuenta atrás' }, { id: 'b', name: 'mitad' }, { id: 'c', name: 'encendido' }];
    const { code } = generateSketch(program([set('b', op('ADD', v('a'), n(1))), set('a', op('DIVIDE', n(5), n(2))), set('c', { type: 'logic_boolean', fields: { BOOL: 'TRUE' } })], [], vars));
    expect(code).toContain('float Cuenta_atras = 0;');
    expect(code).toContain('float mitad = 0;');
    expect(code).toContain('bool encendido = false;');
    expect(code).toContain('Cuenta_atras = 5.0 / 2;');
  });

  it('hace en 32 bits las cuentas que no caben en un int', () => {
    const code = (e: BlockState) => /println\((.*)\);/.exec(generateSketch(program([print(e)])).code)?.[1];
    expect(code(op('ADD', analog, n(1)))).toBe('analogRead(A0) + 1');
    expect(code(op('MULTIPLY', analog, n(5000)))).toBe('analogRead(A0) * 5000L');
    expect(code(op('MULTIPLY', n(60), n(1000)))).toBe('60 * 1000L');
    expect(code(op('MULTIPLY', analog, analog))).toBe('(long)analogRead(A0) * analogRead(A0)');
    expect(code(op('MULTIPLY', op('ADD', n(1), n(2)), op('MINUS', n(3), op('MINUS', n(2), n(1)))))).toBe('(1 + 2) * (3 - (2 - 1))');
  });

  it('los bloques sueltos o desactivados no salen en el código', () => {
    const loose: BlockState = { type: 'elab_toggle', fields: { PIN: '7' } };
    const { code } = generateSketch(program([{ ...loose, disabledReasons: ['MANUALLY_DISABLED'], next: { block: print(n(1)) } }], [], [], [loose]));
    expect(code).not.toContain('7');
    expect(code).toContain('Serial.println(1);');
  });

  it('avisa de los pines que se usan para dos cosas incompatibles', () => {
    const w = (blocks: BlockState[]) => generateSketch(program([], blocks)).warnings.join();
    expect(w([{ type: 'elab_toggle', fields: { PIN: '4' } }, print({ type: 'elab_button', fields: { PIN: '4', WHEN: 'DOWN' } })])).toContain('pin 4');
    expect(w([{ type: 'elab_servo', fields: { PIN: '6' } }, { type: 'elab_analog_write', fields: { PIN: '9' } }])).toContain('9 y 10');
    expect(w([{ type: 'elab_toggle', fields: { PIN: '4' } }])).toBe('');
  });

  it('los nombres con acentos, reservados o en mayúsculas valen en C++', () => {
    expect(['Contraseña nº 2', 'PORTB', '2 luces', '¿?'].map(identifier)).toEqual(['Contrasena_n_2', 'portb', 'v2_luces', 'dato']);
    const { code } = generateSketch(program([set('a', n(1)), set('b', n(2)), set('c', n(3))], [], [{ id: 'a', name: 'delay' }, { id: 'b', name: 'año' }, { id: 'c', name: 'ano' }]));
    expect(code).toContain('delay2 = 1;');
    expect(code).toContain('ano = 2;');
    expect(code).toContain('ano2 = 3;');
  });

  it('un texto o un comentario no pueden romper el código', async () => {
    const text = { type: 'text', fields: { TEXT: 'di "hola" \\ */ \n fin' } };
    await compile(generateSketch(program([{ ...print(text), icons: { comment: { text: 'barra final \\\notra' } } }, { type: 'elab_lcd_print', fields: { ROW: '1' }, inputs: { TEXT: { block: { type: 'text', fields: { TEXT: '20 °C “ñ”' } } } } }])).code);
  });

  it('un archivo ilegible no se abre', () => {
    expect(parseBlocks('{')).toBeNull();
    expect(parseBlocks('{"v":2,"workspace":{}}')).toBeNull();
    expect(parseBlocks('{"v":1,"workspace":{}}')).toEqual({ v: 1, active: false, hash: '', workspace: {} });
  });
});

describe('los programas de bloques compilan', () => {
  it('todos los bloques del cajón, en las dos placas', { timeout: 120_000 }, async () => {
    for (const board of [UNO, TINY]) {
      const all = toolboxBlocks(board).map((b) => (b.type.startsWith('controls_flow') ? { type: 'controls_whileUntil', fields: { MODE: 'UNTIL' }, inputs: { DO: { block: b } } } : b));
      const isValue = (b: BlockState) => /^(math_(?!change)|logic_|text$|elab_(compare|map|millis|button|distance|dht|digital_read|analog_read|serial_available|serial_read))/.test(b.type);
      const uses = (b: BlockState): BlockState => (b.type === 'text' || board === UNO ? print(b) : { type: 'variables_set', fields: { VAR: { id: 'x' } }, inputs: { VALUE: { block: b } } });
      const withVar = all.map((b) => (b.type === 'controls_for' ? { ...b, fields: { VAR: { id: 'x' } } } : b));
      const { code, warnings } = generateSketch(program(withVar.map((b) => (isValue(b) ? uses(b) : b)), [], [{ id: 'x', name: 'x' }]));
      expect(warnings.filter((w) => w.includes('no se reconoce'))).toEqual([]);
      await compile(code, board);
    }
  });

  it('todos los ejemplos, sin avisos', { timeout: 120_000 }, async () => {
    for (const board of [UNO, TINY]) {
      for (const e of blocksExamples(board)) {
        const { code, warnings } = generateSketch(e.workspace);
        expect(warnings, e.id).toEqual([]);
        await compile(code, board);
      }
    }
  });
});

describe('los programas de bloques funcionan', () => {
  it('hace las cuentas, las funciones y los bucles como se leen', { timeout: 60_000 }, async () => {
    const vars = ['i', 'suma', 'x', 'y'].map((id) => ({ id, name: id }));
    const call = (arg: BlockState): BlockState => ({ type: 'procedures_callreturn', extraState: { name: 'doble', params: ['x'] }, inputs: { ARG0: { block: arg } } });
    const sim = await run(
      program(
        [
          print(op('DIVIDE', n(5), n(2))),
          print(op('MULTIPLY', n(300), n(300))),
          print(op('POWER', n(10), n(2))),
          {
            type: 'controls_for',
            fields: { VAR: { id: 'i' } },
            inputs: { FROM: { shadow: n(4) }, TO: { shadow: n(1) }, BY: { shadow: n(1) }, DO: { block: { type: 'math_change', fields: { VAR: { id: 'suma' } }, inputs: { DELTA: { block: v('i') } } } } },
          },
          print(v('suma')),
          print(call(n(1.5))),
          set('y', n(3)),
          { type: 'controls_repeat_ext', inputs: { TIMES: { block: v('y') }, DO: { block: { type: 'math_change', fields: { VAR: { id: 'y' } }, inputs: { DELTA: { shadow: n(1) } } } } } },
          print(v('y')),
          print({ type: 'math_constrain', inputs: { VALUE: { block: call(n(9)) }, LOW: { shadow: n(0) }, HIGH: { shadow: n(10) } } }),
        ],
        [],
        vars,
        [{ type: 'procedures_defreturn', fields: { NAME: 'doble' }, extraState: { params: [{ name: 'x', id: 'x' }] }, inputs: { RETURN: { block: op('MULTIPLY', v('x'), n(2)) } } }],
      ),
    );
    sim.run(0.3);
    expect(serialText(sim).trim().split(/\r\n/)).toEqual(['2.50', '90000', '100', '10', '3.00', '6', '10.00']);
  });

  it('el pulsador cambia el LED una vez por pulsación', { timeout: 60_000 }, async () => {
    const example = blocksExamples(UNO).find((e) => e.id === 'interruptor')!;
    const sim = await run(example.workspace, [['s', 'electromechanical.pushbutton']], [['u', 'D2', 's', '1'], ['s', '2', 'u', 'GND']]);
    const led = () => sim.snapshot().pins['u:D13'];
    sim.run(0.1);
    const off = led();
    sim.setClosed('s', true);
    sim.run(0.3);
    const on = led();
    expect(on).not.toEqual(off);
    sim.setClosed('s', false);
    sim.run(0.2);
    expect(led()).toEqual(on);
    sim.setClosed('s', true);
    sim.run(0.2);
    expect(led()).toEqual(off);
  });
});
