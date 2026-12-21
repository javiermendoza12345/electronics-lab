import { CircuitBuilder, withProps } from '@elab/academy';
import { createCatalog } from '@elab/catalog';
import { TUTORIALS } from '@elab/content';
import { CHALLENGES, PRACTICE_PROJECTS } from '@elab/content/practice';
import type { Circuit, CodeUnit, Project } from '@elab/schema';
import { describe, expect, it } from 'vitest';
import { readSketch } from './sketch';
import { diagnose, findingsFor, type TutorInput } from './tutor';

const catalog = createCatalog();
const resolve = (id: string) => catalog.get(id);

const run = (circuit: Circuit, extra: Partial<TutorInput> = {}) => diagnose({ circuit, analysis: 'op', code: [], resolve, ...extra });
const ids = (circuit: Circuit, extra: Partial<TutorInput> = {}) => run(circuit, extra).findings.map((f) => f.id);
const ofProject = (p: Project) => run(p.circuit, { analysis: p.simulation.analysis, code: p.code ?? [] });

/** Pila, resistencia y LED en serie; cada prueba cambia algo. */
const base = (o: { v?: number; r?: number; color?: string } = {}) =>
  new CircuitBuilder()
    .add('v1', 'power.dc-voltage', 0, 0, { voltage: o.v ?? 5 })
    .add('r1', 'passive.resistor', 8, 0, { resistance: o.r ?? 330 })
    .add('d1', 'semiconductor.led', 16, 0, { color: o.color ?? 'rojo' })
    .add('gnd', 'power.ground', 0, 10);

const good = () => base().wire('v1.+', 'r1.1').wire('r1.2', 'd1.A').wire('d1.K', 'v1.-').wire('v1.-', 'gnd.G').build();

const sketch = (files: string): CodeUnit[] => [{ id: 'c', boardComponentId: 'u1', language: 'arduino-cpp', files: { 'sketch.ino': files } }];
const blink = (pin: string, mode = 'OUTPUT') => `void setup() { pinMode(${pin}, ${mode}); }\nvoid loop() { digitalWrite(${pin}, HIGH); delay(500); digitalWrite(${pin}, LOW); delay(500); }`;
const boardLed = (pin: string) =>
  new CircuitBuilder().add('u1', 'board.arduino-uno', 0, 0).add('r1', 'passive.resistor', 40, 0, { resistance: 220 }).add('d1', 'semiconductor.led', 50, 0).wire(`u1.${pin}`, 'r1.1').wire('r1.2', 'd1.A').wire('d1.K', 'u1.GND').build();

describe('tutor: circuitos que no funcionan', () => {
  it('un circuito correcto no tiene hallazgos y el LED consta como encendido', () => {
    const report = run(good());
    expect(report.findings).toEqual([]);
    const led = report.pieces.get('d1');
    expect(led?.working).toBe(true);
    expect(led?.current).toBeGreaterThan(8e-3);
  });

  it('vacío, sin fuente y sin tierra', () => {
    expect(ids({ components: [], wires: [], junctions: [], labels: [] })).toEqual(['empty']);
    const noSource = new CircuitBuilder().add('r1', 'passive.resistor', 0, 0).add('gnd', 'power.ground', 0, 5).wire('r1.1', 'gnd.G').wire('r1.2', 'gnd.G').build();
    expect(ids(noSource)).toContain('no-source');
    const loose = base().wire('v1.+', 'r1.1').wire('r1.2', 'd1.A').wire('d1.K', 'v1.-').build();
    expect(ids(loose)).toEqual(['loose-ground']);
    expect(ids({ ...loose, components: loose.components.filter((c) => c.id !== 'gnd') })).toContain('no-ground');
  });

  it('LED al revés', () => {
    const c = base().wire('v1.+', 'r1.1').wire('r1.2', 'd1.K').wire('d1.A', 'v1.-').wire('v1.-', 'gnd.G').build();
    const [f] = run(c).findings;
    expect(f?.id).toBe('reversed:d1');
    expect(f?.why).toContain('5 V');
  });

  it('LED sin resistencia', () => {
    const c = base().wire('v1.+', 'd1.A').wire('d1.K', 'v1.-').wire('v1.-', 'gnd.G').build();
    expect(ids(c)).toContain('led-burn:d1');
  });

  it('resistencia demasiado grande: propone un valor', () => {
    const c = withProps({ circuit: good() } as Project, 'r1', { resistance: 100_000 }).circuit;
    const f = run(c).findings.find((x) => x.id === 'low-current:d1');
    expect(f?.components).toEqual(['d1', 'r1']);
    expect(f?.fix).toContain('320 Ω');
  });

  it('tensión insuficiente para un LED azul', () => {
    const c = base({ v: 1.5, color: 'azul' }).wire('v1.+', 'r1.1').wire('r1.2', 'd1.A').wire('d1.K', 'v1.-').wire('v1.-', 'gnd.G').build();
    expect(ids(c)).toEqual(['low-voltage:d1']);
  });

  it('interruptor abierto: es informativo y nombra el interruptor', () => {
    const c = base().add('s1', 'electromechanical.switch-spst', 24, 0, { closed: false }).wire('v1.+', 'r1.1').wire('r1.2', 'd1.A').wire('d1.K', 's1.1').wire('s1.2', 'v1.-').wire('v1.-', 'gnd.G').build();
    const [f] = run(c).findings;
    expect(f).toMatchObject({ id: 'open-switch:d1', severity: 'info', components: ['d1', 's1'] });
  });

  it('camino cortado: señala la pieza con el terminal suelto', () => {
    const c = base().add('r2', 'passive.resistor', 24, 0).wire('v1.+', 'r1.1').wire('r1.2', 'd1.A').wire('d1.K', 'r2.1').wire('v1.-', 'gnd.G').build();
    expect(run(c).findings.find((f) => f.id === 'broken-path:d1')?.components).toContain('r2');
  });

  it('voltímetro en serie, amperímetro en paralelo y condensador en serie', () => {
    const vm = base().add('vm', 'instrument.voltmeter', 24, 0).wire('v1.+', 'r1.1').wire('r1.2', 'd1.A').wire('d1.K', 'vm.+').wire('vm.-', 'v1.-').wire('v1.-', 'gnd.G').build();
    expect(ids(vm)).toContain('voltmeter-series:d1');
    const am = CircuitBuilder.from(good()).add('am', 'instrument.ammeter', 0, 20).wire('am.+', 'v1.+').wire('am.-', 'v1.-').build();
    expect(ids(am)).toContain('ammeter-parallel:am');
    const cap = base().add('c1', 'passive.capacitor', 24, 0).wire('v1.+', 'r1.1').wire('r1.2', 'd1.A').wire('d1.K', 'c1.1').wire('c1.2', 'v1.-').wire('v1.-', 'gnd.G').build();
    expect(ids(cap)).toContain('blocked-by-capacitor:d1');
  });

  it('fuente en cortocircuito y fuentes distintas en paralelo', () => {
    expect(ids(CircuitBuilder.from(good()).wire('v1.+', 'v1.-').build())).toContain('short:v1');
    const two = CircuitBuilder.from(good()).add('v2', 'power.dc-voltage', 0, 20, { voltage: 9 }).wire('v2.+', 'v1.+').wire('v2.-', 'v1.-').build();
    expect(ids(two)).toContain('parallel-sources:v1:v2');
  });

  it('LED puenteado por un cable', () => {
    expect(ids(CircuitBuilder.from(good()).wire('d1.A', 'd1.K').build())).toContain('bypassed:d1');
  });

  it('transistor en corte', () => {
    const c = base().add('q1', 'semiconductor.npn', 24, 0).add('rb', 'passive.resistor', 24, 8, { resistance: 10_000 }).wire('v1.+', 'r1.1').wire('r1.2', 'd1.A').wire('d1.K', 'q1.C').wire('q1.E', 'v1.-').wire('q1.B', 'rb.1').wire('rb.2', 'v1.-').wire('v1.-', 'gnd.G').build();
    expect(run(c).findings.find((f) => f.id === 'transistor-off:d1')?.components).toEqual(['d1', 'q1']);
  });

  it('pieza dañada en una simulación anterior', () => {
    expect(ids(good(), { damaged: new Set(['r1']) })).toContain('broken-part:d1');
  });

  it('se puede preguntar por una pieza', () => {
    const c = base().wire('v1.+', 'r1.1').wire('r1.2', 'd1.K').wire('d1.A', 'v1.-').wire('v1.-', 'gnd.G').build();
    const report = run(c);
    expect(findingsFor(report, 'd1').map((f) => f.id)).toEqual(['reversed:d1']);
    expect(findingsFor(report, 'v1')).toEqual([]);
  });
});

describe('tutor: Arduino', () => {
  const live = (code: string) => ({ analysis: 'interactive' as const, code: sketch(code) });

  it('montaje y programa correctos: nada que decir', () => {
    expect(ids(boardLed('D9'), live(blink('9')))).toEqual([]);
  });

  it('sin pinMode, pin equivocado, PWM donde no hay y puerto serie cerrado', () => {
    expect(ids(boardLed('D9'), live('void setup() {}\nvoid loop() { digitalWrite(9, HIGH); }'))).toContain('write-input-D9:u1');
    const wrong = run(boardLed('D8'), live(blink('9'))).findings.find((f) => f.id === 'unused-pin-D8:u1');
    expect(wrong?.fix).toContain('D9');
    expect(ids(boardLed('D8'), live('void setup() { pinMode(8, OUTPUT); }\nvoid loop() { analogWrite(8, 40); }'))).toContain('no-pwm-D8:u1');
    expect(ids(boardLed('D9'), live(`${blink('9')}\nvoid x() { Serial.println("hola"); }`))).toContain('serial-begin:u1');
  });

  it('pulsador sin resistencia de pull-up', () => {
    const c = new CircuitBuilder().add('u1', 'board.arduino-uno', 0, 0).add('s1', 'electromechanical.pushbutton', 40, 0).wire('u1.D2', 's1.1').wire('s1.2', 'u1.GND').build();
    const code = (mode: string) => live(`void setup() { pinMode(2, ${mode}); }\nvoid loop() { digitalRead(2); }`);
    expect(ids(c, code('INPUT'))).toContain('no-pullup-D2:u1');
    expect(ids(c, code('INPUT_PULLUP'))).toEqual([]);
  });

  it('en las demás placas no lee el programa, pero conoce su alimentación y sus pines', () => {
    const pico = (pin: string) =>
      new CircuitBuilder().add('u1', 'board.raspberry-pi-pico', 0, 0).add('r1', 'passive.resistor', 50, 0, { resistance: 220 }).add('d1', 'semiconductor.led', 60, 0).wire(`u1.${pin}`, 'r1.1').wire('r1.2', 'd1.A').wire('d1.K', 'u1.GND').build();
    expect(ids(pico('GP15'), { analysis: 'interactive', code: [] })).toEqual([]);
    expect(ids(pico('GP15'), { analysis: 'op', code: [] })).toContain('not-realtime');
    const short = new CircuitBuilder().add('u1', 'board.raspberry-pi-pico', 0, 0).wire('u1.VBUS', 'u1.GND').build();
    expect(ids(short, { analysis: 'interactive', code: [] })).toContain('short:u1');
  });

  it('análisis que no ejecuta el programa', () => {
    expect(ids(boardLed('D9'), { analysis: 'op', code: sketch(blink('9')) })).toContain('not-realtime');
  });

  it('lee constantes, ignora comentarios y calla ante lo que no entiende', () => {
    const use = readSketch('#define LED 9\nconst int BOTON = 2; // pinMode(5, OUTPUT)\nvoid setup(){ pinMode(LED, OUTPUT); pinMode(BOTON, INPUT); }\nvoid loop(){ digitalWrite(LED, digitalRead(BOTON)); }');
    expect([...use.modes]).toEqual([['D9', 'OUTPUT'], ['D2', 'INPUT']]);
    expect(use.opaque).toBe(false);
    expect(readSketch('void setup(){ for (int i = 2; i < 8; i++) pinMode(i, OUTPUT); }').opaque).toBe(true);
    expect(readSketch('void setup(){ DDRB = 0xFF; }').opaque).toBe(true);
  });
});

describe('tutor: ejercicios de la Academia', () => {
  it('encuentra el cable mal puesto a propósito en «programación avanzada»', () => {
    const project = TUTORIALS.find((x) => x.id === 'programacion-avanzada')!.project;
    const findings = ofProject(project).findings.filter((f) => f.severity !== 'info');
    expect(findings.map((f) => f.id)).toEqual(['unused-pin-D3:u1']);
    expect(findings[0]?.fix).toContain('D2');
  });
});

describe('tutor: relés y retos', () => {
  const start = (id: string) => CHALLENGES.find((c) => c.id === id)!.start;

  it('transistor sin saturar: culpa al transistor y dice que el motor espera al relé', () => {
    const report = ofProject(start('satura-el-transistor'));
    expect(report.findings.map((f) => [f.id, f.severity])).toEqual([['transistor-weak:k1', 'warning'], ['relay-contact:m1', 'info']]);
    expect(report.findings[0]?.components).toEqual(['k1', 'q1']);
    expect(report.pieces.get('k1')?.working).toBe(false);
  });

  it('LED en un pin que el programa no usa', () => {
    const f = ofProject(start('led-en-el-pin-9')).findings.find((x) => x.id === 'idle-pin:led1');
    expect(f?.why).toContain('D9');
    expect(f?.components).toEqual(['led1', 'u1']);
  });

  const coil = (closed: boolean) =>
    new CircuitBuilder().add('v1', 'power.dc-voltage', 0, 0, { voltage: 12 }).add('gnd', 'power.ground', 0, 10).add('s1', 'electromechanical.switch-spst', 8, 0, { closed }).add('k1', 'electromechanical.relay', 20, 0, { coilVoltage: 12, coilResistance: 400 }).wire('v1.-', 'gnd.G').wire('v1.+', 's1.1');

  it('bobina con el interruptor abierto, cerrada y al revés', () => {
    expect(ids(coil(false).wire('s1.2', 'k1.A1').wire('k1.A2', 'v1.-').build())).toContain('open-switch:k1');
    const on = run(coil(true).wire('s1.2', 'k1.A1').wire('k1.A2', 'v1.-').build());
    expect(on.findings.filter((f) => f.id.endsWith(':k1') && !f.id.startsWith('floating'))).toEqual([]);
    expect(on.pieces.get('k1')?.working).toBe(true);
    expect(ids(coil(true).wire('s1.2', 'k1.A2').wire('k1.A1', 'v1.-').build())).toContain('reversed:k1');
  });
});

describe('tutor: digital', () => {
  it('entrada de una compuerta al aire y salidas unidas', () => {
    const c = new CircuitBuilder().add('a', 'logic.input', 0, 0).add('g', 'logic.and', 10, 0).add('p', 'logic.probe', 20, 0);
    const pins = resolve('logic.and')!.pins.filter((p) => p.kind === 'digital-in').map((p) => p.id);
    const out = resolve('logic.and')!.pins.find((p) => p.kind === 'digital-out')!.id;
    const src = resolve('logic.input')!.pins[0]!.id;
    const probe = resolve('logic.probe')!.pins[0]!.id;
    const circuit = c.wire(`a.${src}`, `g.${pins[0]}`).wire(`g.${out}`, `p.${probe}`).build();
    expect(ids(circuit, { analysis: 'digital' })).toEqual(['floating:g']);
  });
});

describe('tutor: no inventa fallos', () => {
  // Los proyectos verificados en CI funcionan: el tutor no puede decir que tienen un error.
  // Salvo «programación avanzada», que trae el pulsador en el pin equivocado a propósito.
  const projects = [...TUTORIALS, ...PRACTICE_PROJECTS].filter((x) => x.project.circuit.components.length > 0 && x.id !== 'programacion-avanzada');
  it.each(projects.map((x) => [x.id, x.project] as const))('%s', (_id, project) => {
    expect(ofProject(project).findings.filter((f) => f.severity !== 'info')).toEqual([]);
  });
});
