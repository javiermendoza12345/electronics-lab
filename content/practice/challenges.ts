import { CircuitBuilder, arduinoProgram, tutorialProject, withProps, type Check } from '@elab/academy';
import pin9Hex from '@elab/arduino/examples/parpadeo-pin9/parpadeo-pin9.hex?raw';
import pin9Ino from '@elab/arduino/examples/parpadeo-pin9/parpadeo-pin9.ino?raw';
import rapidoHex from '@elab/arduino/examples/parpadeo-2hz/parpadeo-2hz.hex?raw';
import rapidoIno from '@elab/arduino/examples/parpadeo-2hz/parpadeo-2hz.ino?raw';
import parpadeoHex from '@elab/arduino/examples/parpadeo/parpadeo.hex?raw';
import parpadeoIno from '@elab/arduino/examples/parpadeo/parpadeo.ino?raw';
import { START_STOP_ST } from '@elab/plc';
import type { Project } from '@elab/schema';
import { START_STOP_STEPS, startStopProgram } from '../tutorials/avanzado/plc-common';
import { around, between } from '../tutorials/shared';
import { AVANZADO } from './avanzado';
import { BASICO } from './basico';
import { truthColumn } from './digital-kit';
import { DOWN } from './helpers';
import { INTERMEDIO } from './intermedio';
import type { PracticeLevel } from './model';
import { NOVATO } from './novato';
import { UNO_ID, addUno, ledRows } from './uno-layout';

/**
 * Reto con evaluación automática: un circuito o programa de partida que no cumple el
 * objetivo, y las comprobaciones que lo deciden. `solve` es una solución de referencia: en
 * CI se comprueba que el punto de partida falla y que la solución aprueba.
 */
export interface Challenge {
  /** Identificador estable: forma parte de la URL y del progreso guardado. */
  readonly id: string;
  readonly level: PracticeLevel;
  readonly title: string;
  /** Lo que hay que conseguir, en una o dos frases. */
  readonly goal: string;
  /** Qué se puede tocar y qué no. */
  readonly rules: string;
  readonly hint: string;
  /** Explicación de la solución, que se muestra al superar el reto. */
  readonly solution: string;
  readonly start: Project;
  readonly checks: readonly Check[];
  readonly solve: (project: Project) => Project;
}

const fromPractice = (id: string): Project => {
  const found = [...NOVATO, ...BASICO, ...INTERMEDIO, ...AVANZADO].find((p) => p.id === id);
  if (!found) throw new Error(`Falta la práctica ${id}`);
  return found.project;
};

/** Proyecto de partida de un reto: mismo formato que los de la Academia. */
function challengeProject(id: string, title: string, base: Project, changes: Partial<Project> = {}): Project {
  return { ...base, ...changes, id: `reto-${id}`, name: `Reto: ${title}` };
}

const REALTIME = { analysis: 'interactive' } as const;

// ───────────────────────── Novato ─────────────────────────

const led10mA: Challenge = {
  id: 'led-a-10-ma',
  level: 'novato',
  title: 'Salva el LED',
  goal: 'Con 100 Ω el LED conduce más de 30 mA y se quemaría. Elige `R1` para que circulen **10 mA** (entre 9 y 11 mA).',
  rules: 'Cambia solo el valor de `R1`.',
  hint: 'El LED rojo se queda con unos 1,9 V: `R = (5 − 1,9) / 0,010`. Busca el valor comercial más cercano en las calculadoras.',
  solution: '`R = 3,1 V / 10 mA = 310 Ω`. Con el valor comercial de **330 Ω** circulan unos 9,4 mA.',
  start: challengeProject('led-a-10-ma', 'Salva el LED', withProps(fromPractice('led-con-resistencia'), 'r1', { resistance: 100 })),
  checks: [
    { kind: 'led', label: 'El LED sigue encendido', component: 'led1', lit: true },
    { kind: 'reading', label: 'Circulan entre 9 y 11 mA', component: 'am1', range: between(9e-3, 11e-3) },
  ],
  solve: (p) => withProps(p, 'r1', { resistance: 330 }),
};

const divisor33: Challenge = {
  id: 'divisor-3v3',
  level: 'novato',
  title: 'De 5 V a 3,3 V',
  goal: 'Muchos sensores funcionan a 3,3 V. Consigue que el voltímetro marque **3,3 V** (±2 %) a partir de los 5 V de la fuente.',
  rules: 'Cambia `R1`, `R2` o las dos. No cambies la fuente.',
  hint: '`Vout = Vin · R2 / (R1 + R2)`. Si dejas R1 = 10 kΩ, despeja R2.',
  solution: 'Con R1 = 10 kΩ, `R2 = 10 kΩ · 3,3 / 1,7 ≈ 19,4 kΩ`; con **20 kΩ** la salida es 3,33 V.',
  start: challengeProject(
    'divisor-3v3',
    'De 5 V a 3,3 V',
    tutorialProject({
      id: 'x',
      name: 'x',
      kind: 'analog',
      circuit: new CircuitBuilder()
        .add('v1', 'power.dc-voltage', 0, 0, { voltage: 5 })
        .add('r1', 'passive.resistor', 8, 0, { resistance: 10_000 }, DOWN)
        .add('r2', 'passive.resistor', 8, 8, { resistance: 10_000 }, DOWN)
        .add('vm1', 'instrument.voltmeter', 16, 8, {}, DOWN)
        .add('gnd', 'power.ground', 0, 16)
        .chain('v1.+', 'r1.1')
        .chain('r1.2', 'r2.1', 'vm1.+')
        .chain('vm1.-', 'r2.2')
        .wire('v1.-', 'r2.2', [{ x: 0, y: 14 }])
        .wire('v1.-', 'gnd.G')
        .build(),
    }),
  ),
  checks: [{ kind: 'reading', label: 'La salida es de 3,3 V (±2 %)', component: 'vm1', range: around(3.3, 2) }],
  solve: (p) => withProps(p, 'r2', { resistance: 20_000 }),
};

const puente: Challenge = {
  id: 'equilibra-el-puente',
  level: 'novato',
  title: 'Equilibra el puente',
  goal: 'Alguien cambió `R2` a 1,5 kΩ. Ajusta `RX` hasta que el voltímetro del centro marque **0 V** (menos de 10 mV).',
  rules: 'Cambia solo `RX`.',
  hint: 'El puente se equilibra cuando `R1 / R3 = R2 / RX`.',
  solution: '`RX = R2 · R3 / R1 = 1,5 kΩ`: los dos divisores dejan su punto medio a la misma tensión.',
  start: challengeProject('equilibra-el-puente', 'Equilibra el puente', withProps(fromPractice('puente-de-wheatstone'), 'r2', { resistance: 1500 })),
  checks: [{ kind: 'reading', label: 'El voltímetro marca 0 V', component: 'vm1', range: between(-0.01, 0.01) }],
  solve: (p) => withProps(p, 'rx', { resistance: 1500 }),
};

const rc: Challenge = {
  id: 'condensador-medio-segundo',
  level: 'novato',
  title: 'Un condensador más rápido',
  goal: 'Haz que `C1` llegue al 63 % de la carga (unos **3,16 V**) en **0,5 s** en lugar de 1 s.',
  rules: 'Cambia `R1` o `C1`.',
  hint: 'En un τ = R · C se llega al 63 %. Necesitas τ = 0,5 s.',
  solution: 'Con `R1` = 5 kΩ (o C1 = 50 µF) τ = 0,5 s. El valor comercial de 4,7 kΩ también vale: a los 0,5 s tiene 3,27 V.',
  start: challengeProject('condensador-medio-segundo', 'Un condensador más rápido', fromPractice('carga-y-descarga-rc')),
  checks: [{ kind: 'reading', label: 'C1 tiene unos 3,16 V a los 0,5 s', component: 'vm1', at: 0.5, range: around(5 * (1 - Math.exp(-1)), 5) }],
  solve: (p) => withProps(p, 'r1', { resistance: 5000 }),
};

// ───────────────────────── Básico ─────────────────────────

const blink2: Challenge = {
  id: 'parpadeo-a-2-hz',
  level: 'basico',
  title: 'Haz que el LED parpadee a 2 Hz',
  goal: 'El programa enciende y apaga el LED una vez por segundo (1 Hz). Cámbialo para que parpadee **dos veces por segundo** (entre 1,8 y 2,2 Hz).',
  rules: 'Cambia el código, pulsa **Compilar** y vuelve aquí. El circuito no hace falta tocarlo.',
  hint: 'Un parpadeo completo dura `delay` encendido + `delay` apagado. Para 2 Hz el periodo es de 500 ms.',
  solution: 'Con `delay(250)` en las dos esperas el periodo es de 500 ms: 2 parpadeos por segundo.',
  start: challengeProject('parpadeo-a-2-hz', 'Parpadeo a 2 Hz', fromPractice('blink-arduino')),
  checks: [{ kind: 'arduino', label: 'El LED parpadea a 2 Hz', steps: [{ run: 0.1 }, { expectBlink: 'led1', window: 3, range: between(1.8, 2.2) }] }],
  solve: (p) => ({ ...p, code: [arduinoProgram(UNO_ID, 'Parpadeo a 2 Hz', rapidoIno, rapidoHex)] }),
};

const pin9: Challenge = {
  id: 'led-en-el-pin-9',
  level: 'basico',
  title: 'El LED está en otro pin',
  goal: 'El LED está cableado al pin **D9**, pero el programa hace parpadear el 13 y no se enciende. Haz que **parpadee** (1 Hz).',
  rules: 'Puedes cambiar el programa o el cableado, lo que prefieras.',
  hint: '`LED_BUILTIN` es el pin 13. Declara `const int LED = 9;` y úsalo en `pinMode` y `digitalWrite`.',
  solution: 'El programa y el circuito tienen que hablar del mismo pin: `pinMode(9, OUTPUT)` y `digitalWrite(9, …)`.',
  start: challengeProject(
    'led-en-el-pin-9',
    'El LED está en otro pin',
    tutorialProject({
      id: 'x',
      name: 'x',
      kind: 'arduino',
      circuit: ledRows(addUno(new CircuitBuilder()), [{ pin: 9, led: 'led1', resistor: 'r1', color: 'verde' }]).build(),
      simulation: REALTIME,
      code: [arduinoProgram(UNO_ID, 'Parpadeo', parpadeoIno, parpadeoHex)],
    }),
  ),
  checks: [{ kind: 'arduino', label: 'El LED de D9 parpadea a 1 Hz', steps: [{ run: 0.1 }, { expectBlink: 'led1', window: 3, range: between(0.9, 1.1) }] }],
  solve: (p) => ({ ...p, code: [arduinoProgram(UNO_ID, 'Parpadeo en el pin 9', pin9Ino, pin9Hex)] }),
};

// ───────────────────────── Intermedio ─────────────────────────

const transistor: Challenge = {
  id: 'satura-el-transistor',
  level: 'intermedio',
  title: 'El relé no arranca',
  goal: 'Con 1 MΩ en la base el transistor apenas conduce y el relé no se activa. Consigue que la bobina conduzca **más de 25 mA** y que el motor gire.',
  rules: 'Cambia solo `R1`.',
  hint: 'La bobina necesita unos 30 mA y el transistor amplifica unas 100 veces: la base necesita al menos 0,3 mA. `R1 < (12 − 0,7) / 0,3 mA`.',
  solution: 'Con 1 MΩ la base recibe 11 µA: el transistor está en zona activa, no saturado. Con **10 kΩ** recibe 1,1 mA, de sobra para saturarlo.',
  start: challengeProject('satura-el-transistor', 'El relé no arranca', withProps(fromPractice('transistor-rele-motor'), 'r1', { resistance: 1e6 })),
  checks: [
    { kind: 'actuator', label: 'La bobina conduce más de 25 mA', component: 'k1', range: between(25e-3, 1) },
    { kind: 'actuator', label: 'El motor gira', component: 'm1', range: between(5000, 30_000) },
  ],
  solve: (p) => withProps(p, 'r1', { resistance: 10_000 }),
};

const XOR_INPUTS = ['A', 'B'];

function gateCircuit(gate: string) {
  return new CircuitBuilder()
    .add('a', 'logic.input', 0, 0, { value: '0' }, { ref: 'A' })
    .add('b', 'logic.input', 0, 4, { value: '0' }, { ref: 'B' })
    .add('u1', gate, 12, 1)
    .add('py', 'logic.probe', 24, 2, {}, { ref: 'Y' })
    .wire('a.Y', 'u1.A', [{ x: 8, y: 0 }, { x: 8, y: 1 }])
    .wire('b.Y', 'u1.B', [{ x: 8, y: 4 }, { x: 8, y: 3 }])
    .wire('u1.Y', 'py.A')
    .build();
}

const xor: Challenge = {
  id: 'detector-de-diferencia',
  level: 'intermedio',
  title: 'Detector de diferencia',
  goal: 'La sonda `Y` debe valer 1 solo cuando `A` y `B` son **distintas** (tabla 0110). Ahora hay una AND y la tabla da 0001.',
  rules: 'Cambia la puerta por otra (bórrala y coloca la nueva) o combina varias puertas.',
  hint: 'Es la función «o exclusiva». También se puede hacer con `(A OR B) AND NOT (A AND B)`.',
  solution: 'La puerta **XOR** vale 1 cuando el número de unos de la entrada es impar: con dos entradas, cuando son distintas.',
  start: challengeProject(
    'detector-de-diferencia',
    'Detector de diferencia',
    tutorialProject({ id: 'x', name: 'x', kind: 'digital', circuit: gateCircuit('logic.and'), simulation: { analysis: 'digital', digital: { stop: 0.001 } } }),
  ),
  checks: [{ kind: 'truth-table', label: 'Y = A ⊕ B (0110)', component: 'py', column: truthColumn(XOR_INPUTS, (v) => (v['A'] ?? 0) ^ (v['B'] ?? 0)) }],
  solve: (p) => ({ ...p, circuit: gateCircuit('logic.xor') }),
};

// ───────────────────────── Avanzado ─────────────────────────

const ganancia: Challenge = {
  id: 'ganancia-diez',
  level: 'avanzado',
  title: 'Amplifica por diez',
  goal: 'El amplificador no inversor (U2) da ×5,7. Cambia la realimentación para que con 1 V de entrada `VM2` marque **10 V** (±2 %).',
  rules: 'Cambia `R3` o `R4`; no toques el inversor ni la entrada.',
  hint: 'La ganancia del no inversor es `1 + R4 / R3`.',
  solution: 'Con R3 = 10 kΩ hace falta `R4 = 90 kΩ` (el comercial de 91 kΩ da 10,1 V).',
  start: challengeProject('ganancia-diez', 'Amplifica por diez', fromPractice('opamp-inversor-no-inversor')),
  checks: [
    { kind: 'reading', label: 'VM2 marca 10 V', component: 'vm2', range: around(10, 2) },
    { kind: 'reading', label: 'El inversor sigue dando −10 V', component: 'vm1', range: around(-10, 1) },
  ],
  solve: (p) => withProps(p, 'r4', { resistance: 90_000 }),
};

const enclavamiento: Challenge = {
  id: 'enclavamiento-plc',
  level: 'avanzado',
  title: 'Que el motor no se pare al soltar',
  goal: 'El motor solo gira mientras se mantiene pulsado **Marcha**. Haz que siga en marcha al soltarlo y que se pare con **Paro**.',
  rules: 'Cambia el programa en Texto Estructurado del PLC.',
  hint: 'Un contacto del propio motor en paralelo con la marcha la mantiene: `motor := (marcha OR motor) AND …`.',
  solution: '`motor := (marcha OR motor) AND paro AND termico;` es el **enclavamiento**: en cada ciclo el motor se mantiene a sí mismo hasta que se abre el paro.',
  start: challengeProject('enclavamiento-plc', 'Enclavamiento', tutorialProject({ id: 'x', name: 'x', kind: 'plc', plc: startStopProgram('st', { st: START_STOP_ST.replace('(marcha OR motor)', 'marcha') }) })),
  checks: [{ kind: 'plc', label: 'Marcha con enclavamiento y paro', steps: START_STOP_STEPS }],
  solve: (p) => ({ ...p, plc: startStopProgram('st') }),
};

const ADDER_INPUTS = ['A', 'B', 'CI'];

/** Sumador completo; sin `carry` falta la OR que forma el acarreo y la sonda CO queda suelta. */
function adderCircuit(carry: boolean) {
  const b = new CircuitBuilder()
    .add('a', 'logic.input', 0, 0, { value: '1' }, { ref: 'A' })
    .add('b', 'logic.input', 0, 4, { value: '1' }, { ref: 'B' })
    .add('ci', 'logic.input', 0, 12, { value: '0' }, { ref: 'CI' })
    .add('x1', 'logic.xor', 12, 0)
    .add('a1', 'logic.and', 12, 6)
    .add('x2', 'logic.xor', 24, 1)
    .add('a2', 'logic.and', 24, 10)
    .add('ps', 'logic.probe', 36, 2, {}, { ref: 'S' })
    .add('pc', 'logic.probe', 44, 8, {}, { ref: 'CO' })
    .wire('a.Y', 'x1.A')
    .wire('a.Y', 'a1.A', [{ x: 8, y: 0 }, { x: 8, y: 6 }])
    .wire('b.Y', 'x1.B', [{ x: 10, y: 4 }, { x: 10, y: 2 }])
    .wire('b.Y', 'a1.B', [{ x: 10, y: 4 }, { x: 10, y: 8 }])
    .wire('x1.Y', 'x2.A')
    .wire('x1.Y', 'a2.A', [{ x: 21, y: 1 }, { x: 21, y: 10 }])
    .wire('ci.Y', 'x2.B', [{ x: 22, y: 12 }, { x: 22, y: 3 }])
    .wire('ci.Y', 'a2.B')
    .wire('x2.Y', 'ps.A');
  if (carry) {
    b.add('o1', 'logic.or', 34, 7)
      .wire('a1.Y', 'o1.A')
      .wire('a2.Y', 'o1.B', [{ x: 32, y: 11 }, { x: 32, y: 9 }])
      .wire('o1.Y', 'pc.A');
  }
  return b.build();
}

const acarreo: Challenge = {
  id: 'completa-el-sumador',
  level: 'avanzado',
  title: 'Completa el sumador',
  goal: 'Al sumador completo le falta el **acarreo**: la sonda `CO` está suelta. Añade lo que falta para que `CO` valga 1 cuando hay dos o más unos (tabla 00010111).',
  rules: 'Puedes añadir puertas y cables. La suma `S` tiene que seguir funcionando.',
  hint: '`CO = A·B + CI·(A ⊕ B)`: las dos AND ya están; falta juntarlas con una OR.',
  solution: 'Una puerta **OR** une las dos AND: hay acarreo si A y B valen 1, o si vale 1 una de ellas y también el acarreo de entrada.',
  start: challengeProject(
    'completa-el-sumador',
    'Completa el sumador',
    tutorialProject({ id: 'x', name: 'x', kind: 'digital', circuit: adderCircuit(false), simulation: { analysis: 'digital', digital: { stop: 0.001 } } }),
  ),
  checks: [
    { kind: 'truth-table', label: 'S = A ⊕ B ⊕ CI', component: 'ps', column: truthColumn(ADDER_INPUTS, (v) => (v['A'] ?? 0) ^ (v['B'] ?? 0) ^ (v['CI'] ?? 0)) },
    { kind: 'truth-table', label: 'CO = 1 con dos o más unos', component: 'pc', column: truthColumn(ADDER_INPUTS, (v) => ((v['A'] ?? 0) + (v['B'] ?? 0) + (v['CI'] ?? 0) >= 2 ? 1 : 0)) },
  ],
  solve: (p) => ({ ...p, circuit: adderCircuit(true) }),
};

// ───────────────────────── Experto ─────────────────────────

/** Fuente de 5 V, amperímetro y una carga de 10 kΩ; con `divider` se intercala R1 y R2. */
function loadCircuit(divider: boolean) {
  const b = new CircuitBuilder()
    .add('v1', 'power.dc-voltage', 0, 0, { voltage: 5 })
    .add('am1', 'instrument.ammeter', 4, -4)
    .add('rl', 'passive.resistor', 28, 0, { resistance: 10_000 }, { ...DOWN, ref: 'RL' })
    .add('vm1', 'instrument.voltmeter', 34, 0, {}, DOWN)
    .add('gnd', 'power.ground', 0, 12)
    .wire('v1.+', 'am1.+', [{ x: 0, y: -4 }])
    .chain('rl.1', 'vm1.+')
    .chain('vm1.-', 'rl.2')
    .wire('v1.-', 'rl.2', [{ x: 0, y: 10 }, { x: 28, y: 10 }])
    .wire('v1.-', 'gnd.G');
  if (!divider) return b.wire('am1.-', 'rl.1', [{ x: 28, y: -4 }]).build();
  return b
    .add('r1', 'passive.resistor', 14, -4, { resistance: 2700 })
    .add('r2', 'passive.resistor', 22, 0, { resistance: 10_000 }, DOWN)
    .chain('am1.-', 'r1.1')
    .wire('r1.2', 'rl.1', [{ x: 28, y: -4 }])
    .wire('r2.1', 'r1.2', [{ x: 22, y: -4 }])
    .wire('r2.2', 'rl.2', [{ x: 22, y: 10 }])
    .build();
}

const disenaDivisor: Challenge = {
  id: 'divisor-con-carga',
  level: 'experto',
  title: 'Diseña un divisor con carga',
  goal: 'La carga `RL` (10 kΩ) necesita **3,3 V** (±3 %), pero ahora recibe 5 V. Diseña un divisor que se los dé sin que la fuente entregue **más de 1 mA**.',
  rules: 'Añade las resistencias que necesites entre la fuente y la carga. No cambies `RL`, la fuente ni los instrumentos.',
  hint: 'La carga queda en paralelo con R2: calcula con `R2 ∥ RL`. Con R2 = 10 kΩ el paralelo es 5 kΩ y `R1 = 5 kΩ · 1,7 / 3,3`.',
  solution: 'Con R2 = 10 kΩ (5 kΩ en paralelo con la carga) y R1 = 2,7 kΩ la carga recibe 3,25 V y la fuente entrega 0,65 mA. Si se ignora la carga al calcular, la salida queda muy por debajo de 3,3 V.',
  start: challengeProject('divisor-con-carga', 'Diseña un divisor con carga', tutorialProject({ id: 'x', name: 'x', kind: 'analog', circuit: loadCircuit(false) })),
  checks: [
    { kind: 'reading', label: 'La carga recibe 3,3 V (±3 %)', component: 'vm1', range: around(3.3, 3) },
    { kind: 'reading', label: 'La fuente entrega 1 mA o menos', component: 'am1', range: between(0, 1e-3) },
  ],
  solve: (p) => ({ ...p, circuit: loadCircuit(true) }),
};

/** Retos con evaluación automática, del más sencillo al más difícil. */
export const CHALLENGES: readonly Challenge[] = [led10mA, divisor33, puente, rc, blink2, pin9, transistor, xor, ganancia, enclavamiento, acarreo, disenaDivisor];

export function challengeById(id: string): Challenge | undefined {
  return CHALLENGES.find((c) => c.id === id);
}
