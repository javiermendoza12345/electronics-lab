import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { ArduinoSimulation, BOARDS, parseIntelHex, type DebugInfo } from '../index.js';
import { UNO, circuitOf, serialText, type Part, type Wire } from '../test-kit.js';
import { EmscriptenToolHost, type EmscriptenFactory } from './emscripten-host.js';
import { Sysroot, compileSketch, type CompileResult } from './toolchain.js';

/** Compilación con información de depuración y para el ATtiny85, y lo compilado en marcha. */

const DIST = new URL('../../../../frontend/public/engines/avr-gcc/', import.meta.url);
const asset = (name: string) => gunzipSync(readFileSync(new URL(name, DIST)));
const host = new EmscriptenToolHost(async (tool) => {
  const mod = (await import(new URL(`${tool}.mjs`, DIST).href)) as { default: EmscriptenFactory };
  return { factory: mod.default, wasm: await WebAssembly.compile(asset(`${tool}.wasm.gzip`)) };
});
const sysroot = Sysroot.fromTar(asset('sysroot.tar.gzip'));
const tinySysroot = sysroot.extend(asset('sysroot-attiny85.tar.gzip'));

type Built = Extract<CompileResult, { ok: true }>;
const ok = (r: CompileResult): Built => {
  if (!r.ok) throw new Error(r.log);
  return r;
};

function debugUno(built: Built, parts: readonly Part[] = [], wires: readonly Wire[] = []): ArduinoSimulation {
  const info = built.debug;
  if (!info) throw new Error('sin información de depuración');
  return new ArduinoSimulation(circuitOf([['u', 'board.arduino-uno'], ...parts], wires), new Map([['u', parseIntelHex(built.hex, UNO.flashBytes)]]), {
    debug: new Map<string, DebugInfo>([['u', info]]),
  });
}

const SKETCH = `struct Punto { int x; int y; };
Punto p = {3, -4};
int total = 0;
const char *nombre = "hola";
float media = 1.5;

int doble(int n) {
  int r = n * 2;
  return r;
}

void setup() {
  Serial.begin(115200);
  pinMode(p.x + 10, media > 1 && nombre[0] == 'h' && p.y < 0 ? OUTPUT : INPUT);
}

void loop() {
  for (byte i = 0; i < 3; i++) {
    total += doble(i);
  }
  digitalWrite(13, HIGH);
  delay(5);
  Serial.println(total);
}
`;

describe('depurador de Arduino', () => {
  it('se detiene en las líneas, entra y sale de funciones y muestra variables', { timeout: 60_000 }, async () => {
    const sim = debugUno(ok(await compileSketch(SKETCH, host, sysroot, { debug: true })));
    const step = (command: 'into' | 'over' | 'out' | 'continue'): number | undefined => {
      sim.debugCommand('u', command);
      sim.run(0.05);
      return sim.paused?.line;
    };
    const local = (name: string): string | null | undefined => sim.paused?.locals.find((v) => v.name === name)?.value;
    sim.setBreakpoints('u', [19]);
    sim.run(0.05);
    expect(sim.paused?.line).toBe(19);
    expect(local('i')).toBe('0');
    expect(sim.paused?.stack[0]?.name).toBe('loop');
    const at = sim.time;
    sim.run(1);
    expect(sim.time).toBe(at);

    expect(step('continue')).toBe(19);
    expect(local('i')).toBe('1');
    expect(step('into')).toBe(8);
    expect(sim.paused?.stack.map((f) => f.name).slice(0, 2)).toEqual(['doble', 'loop']);
    expect(local('n')).toBe('1');
    expect(step('over')).toBe(9);
    expect(local('r')).toBe('2');
    expect(step('out')).toBe(18);
    const globals = new Map(sim.paused?.globals.map((v) => [v.name, v.value]));
    expect(Object.fromEntries(globals)).toMatchObject({ total: '2', p: '{x: 3, y: -4}', nombre: expect.stringContaining('"hola"'), media: '1.5' });

    // Un punto en una línea sin código vale para la siguiente que lo tiene.
    sim.setBreakpoints('u', [20]);
    expect(step('continue')).toBe(21);
    expect(step('over')).toBe(22);
    // «Línea siguiente» pasa por encima de delay() entera.
    const before = sim.time;
    expect(step('over')).toBe(23);
    expect(sim.time - before).toBeGreaterThan(0.004);
    sim.setBreakpoints('u', []);
    step('continue');
    expect(sim.paused).toBeNull();
    expect(serialText(sim)).toMatch(/^6\r\n12\r\n/);
    expect(step('continue')).toBeUndefined();
    sim.debugCommand('u', 'pause');
    sim.run(0.02);
    expect(sim.paused?.line).toBeGreaterThan(0);
  });
});

describe('ATtiny85', () => {
  const tiny = BOARDS['attiny85']!;
  const start = (built: Built, parts: readonly Part[], wires: readonly Wire[]): ArduinoSimulation =>
    new ArduinoSimulation(circuitOf([['u', 'board.attiny85'], ...parts], wires), new Map([['u', parseIntelHex(built.hex, tiny.flashBytes)]]));

  it('funciona con una pila: temporización, PWM, conversor y nada sin alimentación', { timeout: 60_000 }, async () => {
    const source = `void setup() { pinMode(4, OUTPUT); pinMode(0, OUTPUT); analogWrite(0, 64); }
void loop() {
  digitalWrite(4, analogRead(A1) > 300);
  delay(100);
  digitalWrite(4, LOW);
  delay(100);
}
`;
    const built = ok(await compileSketch(source, host, tinySysroot, { target: 'attiny85' }));
    const parts: Part[] = [
      ['b', 'power.dc-voltage', { voltage: 4 }],
      ['g', 'power.ground'],
      ['r1', 'passive.resistor', { resistance: 10_000 }],
      ['r2', 'passive.resistor', { resistance: 10_000 }],
      ['v', 'instrument.voltmeter'],
    ];
    const signal: Wire[] = [
      ['b', '-', 'g', 'G'],
      ['b', '+', 'r1', '1'],
      ['r1', '2', 'r2', '1'],
      ['r2', '2', 'g', 'G'],
      ['r1', '2', 'u', 'PB2'],
      ['u', 'PB0', 'v', '+'],
      ['v', '-', 'g', 'G'],
    ];
    const sim = start(built, parts, [...signal, ['b', '+', 'u', 'VCC']]);
    const states: (string | undefined)[] = [];
    for (let i = 0; i < 6; i++) {
      sim.run(0.05);
      states.push(sim.snapshot().pins['u:PB4']);
      sim.run(0.05);
    }
    expect(states).toEqual(['high', 'low', 'high', 'low', 'high', 'low']);
    sim.snapshot();
    sim.run(0.1);
    expect(sim.snapshot().probes[0]).toBeCloseTo((4 * 65) / 256, 1);

    const dead = start(built, parts, signal);
    dead.run(0.05);
    expect(dead.snapshot().pins['u:PB4']).toBe('input');
  });

  it('explica que no tiene puerto serie', { timeout: 60_000 }, async () => {
    const r = await compileSketch('void setup() { Serial.begin(9600); }\nvoid loop() {}\n', host, tinySysroot, { target: 'attiny85' });
    expect(r.ok).toBe(false);
    expect(r.ok ? [] : r.diagnostics.map((d) => d.hint)).toContainEqual(expect.stringContaining('SoftwareSerial'));
  });
});
