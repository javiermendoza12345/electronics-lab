import { CircuitBuilder, arduinoProgram, withProps, type PlcStep } from '@elab/academy';
import puenteHex from '@elab/arduino/examples/servo-puente-h/servo-puente-h.hex?raw';
import puenteIno from '@elab/arduino/examples/servo-puente-h/servo-puente-h.ino?raw';
import seguidorHex from '@elab/arduino/examples/seguidor-de-luz/seguidor-de-luz.hex?raw';
import seguidorIno from '@elab/arduino/examples/seguidor-de-luz/seguidor-de-luz.ino?raw';
import ventiladorHex from '@elab/arduino/examples/ventilador-dht11/ventilador-dht11.hex?raw';
import ventiladorIno from '@elab/arduino/examples/ventilador-dht11/ventilador-dht11.ino?raw';
import { START_STOP_LADDER } from '@elab/plc';
import type { PlcProgram } from '@elab/schema';
import { START_STOP_STEPS, THERMAL_TRIP_STEPS, pulse, startStopProgram } from '../tutorials/avanzado/plc-common';
import { around, between } from '../tutorials/shared';
import { DOWN, UP, plcProgram, practiceProject } from './helpers';
import { tableroTrifasico, arranqueMotor } from './instalaciones';
import type { PracticeProject } from './model';
import { reguladorTriac } from './potencia';
import { BOTTOM, RIGHT_X, UNO_ID, addUno, analogDivider, rowOf } from './uno-layout';

const REALTIME = { analysis: 'interactive' } as const;
const RUN_STEPS = 'Pulsa **Iniciar simulación** (análisis *Tiempo real*): la placa ejecuta el programa compilado del sketch.';

/** Fuente simétrica de ±12 V para los amplificadores operacionales: `vp` (+12) y `vn` (−12). */
function dualSupply(b: CircuitBuilder, x: number, y: number): CircuitBuilder {
  return b
    .add('vp', 'power.dc-voltage', x, y, { voltage: 12 })
    .add('vn', 'power.dc-voltage', x, y + 8, { voltage: 12 })
    .add('gnd', 'power.ground', x + 4, y + 7)
    .wire('vp.-', 'vn.+')
    .wire('vp.-', 'gnd.G', [{ x: x + 4, y: y + 6 }]);
}

// ───────────────────────── 555 astable ─────────────────────────

const F555 = 1.44 / ((1000 + 2 * 10_000) * 10e-6);

const astable555: PracticeProject = {
  id: 'astable-555',
  level: 'avanzado',
  title: 'Intermitente con el temporizador 555',
  summary: 'El circuito integrado más famoso: un 555 en modo astable hace parpadear un LED unas 7 veces por segundo.',
  concepts: ['555', 'Astable', 'Ciclo de trabajo'],
  explanation: [
    'El condensador C1 se carga a través de R1 + R2 y se descarga solo por R2 (el pin `DIS` lo lleva a GND). Dos comparadores internos vigilan su tensión: al llegar a 2/3 de VCC (6 V) la salida pasa a 0 y empieza la descarga; al bajar a 1/3 (3 V) vuelve a 9 V.',
    'Tiempos: alto `0,693 · (R1 + R2) · C = 76 ms`, bajo `0,693 · R2 · C = 69 ms`. Frecuencia: `f = 1,44 / ((R1 + 2·R2) · C) ≈ 6,9 Hz`.',
    'El 555 sirve de intermitente, de generador de tonos, de temporizador de un disparo (modo monoestable) o de PWM.',
  ],
  steps: ['El análisis está en **Transitorio** (0,5 s).', 'Simula y compara las dos curvas: la del condensador sube y baja entre 3 y 6 V; la salida es cuadrada.'],
  expected: `El condensador oscila entre **3 V y 6 V** y la salida es una onda cuadrada de unos **${F555.toFixed(1).replace('.', ',')} Hz**.`,
  variations: [{ text: 'Cambia C1 a 1 µF: la frecuencia sube a 69 Hz y el LED parece encendido siempre (más rápido de lo que ve el ojo).' }, { text: 'Cambia el LED por un altavoz con C1 = 10 nF: oirás un tono de unos 7 kHz.' }],
  project: practiceProject('astable-555', 'Astable con 555', {
    kind: 'analog',
    circuit: new CircuitBuilder()
      .add('v1', 'power.dc-voltage', 0, 0, { voltage: 9 })
      .add('u1', 'semiconductor.timer-555', 12, 2)
      .add('r1', 'passive.resistor', 26, -10, { resistance: 1000 }, DOWN)
      .add('r2', 'passive.resistor', 26, -2, { resistance: 10_000 }, DOWN)
      .add('c1', 'passive.capacitor-electrolytic', 6, 12, { capacitance: 10e-6 }, DOWN)
      .add('r3', 'passive.resistor', 32, 4, { resistance: 470 })
      .add('led1', 'semiconductor.led', 42, 4, { color: 'rojo' }, DOWN)
      .add('vm1', 'instrument.voltmeter', 2, 12, {}, DOWN)
      .add('vm2', 'instrument.voltmeter', 48, 4, {}, DOWN)
      .add('gnd', 'power.ground', 0, 22)
      .wire('v1.+', 'r1.1', [{ x: 0, y: -10 }])
      .wire('u1.VCC', 'r1.1', [{ x: 20, y: -10 }])
      .wire('u1.RST', 'u1.VCC', [{ x: 10, y: 8 }, { x: 10, y: -8 }, { x: 20, y: -8 }])
      .chain('r1.2', 'r2.1')
      .wire('u1.DIS', 'r1.2', [{ x: 22, y: 6 }, { x: 22, y: -4 }, { x: 26, y: -4 }])
      .wire('r2.2', 'c1.+', [{ x: 26, y: 10 }, { x: 6, y: 10 }])
      .wire('c1.+', 'u1.THR', [{ x: 6, y: 4 }])
      .chain('u1.THR', 'u1.TRIG')
      .chain('c1.+', 'vm1.+')
      .wire('u1.OUT', 'r3.1')
      .chain('r3.2', 'led1.A')
      .wire('r3.1', 'vm2.+', [{ x: 32, y: 0 }, { x: 48, y: 0 }])
      .wire('vm2.-', 'led1.K')
      .wire('led1.K', 'u1.GND', [{ x: 42, y: 20 }, { x: 20, y: 20 }])
      .wire('u1.GND', 'c1.-', [{ x: 20, y: 20 }, { x: 6, y: 20 }])
      .chain('c1.-', 'vm1.-')
      .wire('vm1.-', 'v1.-', [{ x: 2, y: 20 }, { x: 0, y: 20 }])
      .wire('v1.-', 'gnd.G')
      .build(),
    simulation: { analysis: 'tran', tran: { step: 1e-4, stop: 0.5 } },
  }),
  checks: [
    { kind: 'reading', label: 'Salida alta en el primer ciclo (LED encendido)', component: 'vm2', at: 0.1, range: between(8, 9.1) },
    { kind: 'reading', label: 'Salida baja durante la descarga (LED apagado)', component: 'vm2', at: 0.3, range: between(-0.1, 0.5) },
    { kind: 'reading', label: 'Vuelve a subir: el circuito oscila', component: 'vm2', at: 0.37, range: between(8, 9.1) },
    { kind: 'reading', label: 'El condensador queda entre 3 V y 6 V', component: 'vm1', at: 0.3, range: between(2.9, 6.1) },
  ],
};

// ───────────────────────── Amplificador operacional inversor y no inversor ─────────────────────────

const opamps: PracticeProject = {
  id: 'opamp-inversor-no-inversor',
  level: 'avanzado',
  title: 'Amplificador operacional inversor y no inversor',
  summary: 'La misma entrada de 1 V amplificada de dos formas: ×(−10) y ×5,7.',
  concepts: ['Amplificador operacional', 'Realimentación negativa', 'Ganancia'],
  explanation: [
    'Con **realimentación negativa**, el operacional ajusta su salida hasta que sus dos entradas tienen la misma tensión (cortocircuito virtual) y por ellas no entra corriente.',
    '**Inversor** (U1): la entrada `−` está a 0 V, así que por R1 circulan `1 V / 10 kΩ = 0,1 mA`, que salen por R2: `Vout = −0,1 mA · 100 kΩ = −10 V`. Ganancia `−R2/R1 = −10`.',
    '**No inversor** (U2): la entrada `−` sigue a la `+` (1 V); el divisor R4–R3 obliga a que `Vout · R3/(R3+R4) = 1 V`. Ganancia `1 + R4/R3 = 5,7`.',
    'La salida no puede pasar de la alimentación (±12 V): con 2 V de entrada el inversor se **satura**.',
  ],
  steps: ['Simula el **Punto de operación**.', 'Lee VM1 (inversor) y VM2 (no inversor).', 'Sube V1 a 2 V y observa cuál se satura.'],
  expected: 'VM1 marca **−10 V** y VM2 **5,7 V**.',
  variations: [
    {
      text: 'Sube la entrada a 2 V: el inversor se satura cerca de −12 V en lugar de dar −20 V.',
      apply: (p) => withProps(p, 'vin', { voltage: 2 }),
      checks: [{ kind: 'reading', label: 'Con 2 V el inversor se satura', component: 'vm1', range: between(-12.01, -11) }],
    },
  ],
  project: practiceProject('opamp-inversor-no-inversor', 'Operacional inversor y no inversor', {
    kind: 'analog',
    circuit: dualSupply(new CircuitBuilder(), -16, 4)
      .add('vin', 'power.dc-voltage', 0, 4, { voltage: 1 }, { ref: 'V1' })
      .add('gnd2', 'power.ground', 0, 13)
      .add('r1', 'passive.resistor', 6, -1, { resistance: 10_000 })
      .add('r2', 'passive.resistor', 16, -7, { resistance: 100_000 })
      .add('u1', 'analog.opamp', 16, 0)
      .add('gnd3', 'power.ground', 14, 4)
      .add('vm1', 'instrument.voltmeter', 28, 0, {}, DOWN)
      .add('u2', 'analog.opamp', 16, 22)
      .add('r3', 'passive.resistor', 10, 21, { resistance: 10_000 }, { ...DOWN, rotation: 270 })
      .add('r4', 'passive.resistor', 16, 15, { resistance: 47_000 })
      .add('vm2', 'instrument.voltmeter', 28, 22, {}, DOWN)
      .wire('vin.-', 'gnd2.G')
      .wire('vin.+', 'r1.1', [{ x: 0, y: -1 }])
      .chain('r1.2', 'u1.IN-')
      .wire('r2.1', 'u1.IN-', [{ x: 14, y: -7 }, { x: 14, y: -1 }])
      .wire('r2.2', 'u1.OUT', [{ x: 23, y: -7 }, { x: 23, y: 0 }])
      .wire('u1.IN+', 'gnd3.G', [{ x: 14, y: 1 }])
      .chain('u1.OUT', 'vm1.+')
      .wire('vm1.-', 'gnd3.G', [{ x: 28, y: 8 }, { x: 14, y: 8 }])
      .wire('vin.+', 'u2.IN+', [{ x: 2, y: 4 }, { x: 2, y: 23 }])
      .wire('u2.IN-', 'r3.2', [{ x: 10, y: 21 }])
      .wire('r3.1', 'gnd3.G', [{ x: 10, y: 30 }, { x: 4, y: 30 }, { x: 4, y: 8 }, { x: 14, y: 8 }])
      .wire('r4.1', 'u2.IN-', [{ x: 14, y: 15 }, { x: 14, y: 21 }])
      .wire('r4.2', 'u2.OUT', [{ x: 23, y: 15 }, { x: 23, y: 22 }])
      .chain('u2.OUT', 'vm2.+')
      .wire('vm2.-', 'r3.1', [{ x: 28, y: 30 }, { x: 10, y: 30 }])
      .wire('u1.V+', 'vp.+', [{ x: 19, y: -10 }, { x: -16, y: -10 }])
      .wire('u2.V+', 'vp.+', [{ x: 19, y: 12 }, { x: -12, y: 12 }, { x: -12, y: -10 }, { x: -16, y: -10 }])
      .wire('u1.V-', 'vn.-', [{ x: 19, y: 10 }, { x: -8, y: 10 }, { x: -8, y: 34 }, { x: -16, y: 34 }])
      .wire('u2.V-', 'vn.-', [{ x: 19, y: 34 }, { x: -16, y: 34 }])
      .build(),
  }),
  checks: [
    { kind: 'reading', label: 'Inversor: −10 V', component: 'vm1', range: around(-10, 1) },
    { kind: 'reading', label: 'No inversor: 5,7 V', component: 'vm2', range: around(5.7, 1) },
  ],
};

// ───────────────────────── Filtros activos ─────────────────────────

const FC = 1 / (2 * Math.PI * 10_000 * 15e-9);

const filtros: PracticeProject = {
  id: 'filtros-activos',
  level: 'avanzado',
  title: 'Filtros pasa-bajos y pasa-altos con operacional',
  summary: 'La misma señal entra en dos filtros de 1 kHz: uno deja pasar los graves y el otro los agudos.',
  concepts: ['Filtro activo', 'Frecuencia de corte', 'Diagrama de Bode'],
  explanation: [
    '**Pasa-bajos** (U1): el condensador C1 está en paralelo con la resistencia de realimentación. A frecuencias bajas no hace nada (ganancia −1); a frecuencias altas cortocircuita la realimentación y la ganancia cae.',
    '**Pasa-altos** (U2): el condensador C2 está en serie con la entrada. A frecuencias bajas bloquea la señal; a frecuencias altas pasa entera.',
    'Los dos cortan a `fc = 1 / (2π · R · C) = 1 / (2π · 10 kΩ · 15 nF) ≈ 1,06 kHz`. Por debajo de fc el pasa-bajos deja pasar y el pasa-altos atenúa; por encima, al revés.',
  ],
  steps: [
    'El análisis está en **AC**: simula y mira el diagrama de Bode de los dos voltímetros (de 10 Hz a 100 kHz).',
    'Cambia a **Transitorio** para ver las dos salidas en el tiempo con una entrada de 100 Hz.',
    'Sube la frecuencia de V1 a 10 kHz y repite el transitorio.',
  ],
  expected: 'Con 100 Hz el pasa-bajos da casi 1 V de pico y el pasa-altos menos de 0,1 V. A 10 kHz, al revés. En el Bode, las dos curvas se cruzan en 1,06 kHz (−3 dB).',
  variations: [
    {
      text: 'Sube la frecuencia de la entrada a 10 kHz: ahora pasa el pasa-altos y el pasa-bajos atenúa.',
      apply: (p) => withProps(p, 'vin', { frequency: 10_000 }),
      checks: [
        { kind: 'reading', label: 'A 10 kHz el pasa-altos da casi −1 V en el pico de la entrada', component: 'vm2', at: 0.020025, range: between(-1.05, -0.9) },
        { kind: 'reading', label: 'y el pasa-bajos casi nada', component: 'vm1', at: 0.020025, range: between(-0.2, 0.2) },
      ],
    },
  ],
  project: practiceProject('filtros-activos', 'Filtros activos', {
    kind: 'analog',
    circuit: dualSupply(new CircuitBuilder(), -16, 4)
      .add('vin', 'power.ac-voltage', 0, 4, { amplitude: 1, frequency: 100 }, { ref: 'V1' })
      .add('gnd2', 'power.ground', 0, 13)
      .add('r1', 'passive.resistor', 6, -1, { resistance: 10_000 })
      .add('r2', 'passive.resistor', 16, -7, { resistance: 10_000 })
      .add('c1', 'passive.capacitor', 16, -12, { capacitance: 15e-9 })
      .add('u1', 'analog.opamp', 16, 0)
      .add('gnd3', 'power.ground', 14, 4)
      .add('vm1', 'instrument.voltmeter', 28, 0, {}, DOWN)
      .add('c2', 'passive.capacitor', 2, 21, { capacitance: 15e-9 })
      .add('r3', 'passive.resistor', 8, 21, { resistance: 10_000 })
      .add('r4', 'passive.resistor', 16, 15, { resistance: 10_000 })
      .add('u2', 'analog.opamp', 16, 22)
      .add('vm2', 'instrument.voltmeter', 28, 22, {}, DOWN)
      .wire('vin.-', 'gnd2.G')
      .wire('vin.+', 'r1.1', [{ x: 0, y: -1 }])
      .chain('r1.2', 'u1.IN-')
      .wire('r2.1', 'u1.IN-', [{ x: 14, y: -7 }, { x: 14, y: -1 }])
      .wire('c1.1', 'r2.1', [{ x: 14, y: -12 }, { x: 14, y: -7 }])
      .wire('r2.2', 'u1.OUT', [{ x: 23, y: -7 }, { x: 23, y: 0 }])
      .wire('c1.2', 'r2.2', [{ x: 23, y: -12 }, { x: 23, y: -7 }])
      .wire('u1.IN+', 'gnd3.G', [{ x: 14, y: 1 }])
      .chain('u1.OUT', 'vm1.+')
      .wire('vm1.-', 'gnd3.G', [{ x: 28, y: 8 }, { x: 14, y: 8 }])
      .wire('vin.+', 'c2.1', [{ x: 0, y: 2 }, { x: -2, y: 2 }, { x: -2, y: 21 }])
      .chain('c2.2', 'r3.1')
      .chain('r3.2', 'u2.IN-')
      .wire('r4.1', 'u2.IN-', [{ x: 14, y: 15 }, { x: 14, y: 21 }])
      .wire('r4.2', 'u2.OUT', [{ x: 23, y: 15 }, { x: 23, y: 22 }])
      .wire('u2.IN+', 'vm2.-', [{ x: 14, y: 23 }, { x: 14, y: 30 }, { x: 28, y: 30 }])
      .wire('vm2.-', 'gnd3.G', [{ x: 32, y: 28 }, { x: 32, y: 8 }, { x: 28, y: 8 }])
      .chain('u2.OUT', 'vm2.+')
      .wire('u1.V+', 'vp.+', [{ x: 19, y: -14 }, { x: -16, y: -14 }])
      .wire('u2.V+', 'vp.+', [{ x: 19, y: 12 }, { x: -12, y: 12 }, { x: -12, y: -14 }, { x: -16, y: -14 }])
      .wire('u1.V-', 'vn.-', [{ x: 19, y: 10 }, { x: -8, y: 10 }, { x: -8, y: 34 }, { x: -16, y: 34 }])
      .wire('u2.V-', 'vn.-', [{ x: 19, y: 34 }, { x: -16, y: 34 }])
      .build(),
    simulation: { analysis: 'ac', ac: { sweep: 'dec', points: 20, fStart: 10, fStop: 100_000 }, tran: { step: 2e-6, stop: 0.025 } },
  }),
  checks: [
    { kind: 'reading', label: 'A 100 Hz el pasa-bajos da casi −1 V en el pico de la entrada', component: 'vm1', at: 0.0225, range: between(-1.05, -0.9) },
    { kind: 'reading', label: 'y el pasa-altos casi nada', component: 'vm2', at: 0.0225, range: between(-0.2, 0.2) },
  ],
};
void FC;

// ───────────────────────── Servo y motor con puente H ─────────────────────────

function puenteCircuit() {
  const row = rowOf(5, [5, 6, 9]) - 6;
  const x = RIGHT_X + 6;
  return addUno(new CircuitBuilder())
    .add('vm', 'power.dc-voltage', RIGHT_X + 34, row - 10, { voltage: 5 }, { ref: 'VMOT' })
    .add('q1', 'semiconductor.pmos', x, row - 6, { model: 'BS250' })
    .add('q2', 'semiconductor.nmos', x, row + 4, { model: '2N7000' })
    .add('q3', 'semiconductor.pmos', x + 22, row - 6, { model: 'BS250' }, { flipped: true })
    .add('q4', 'semiconductor.nmos', x + 22, row + 4, { model: '2N7000' }, { flipped: true })
    .add('m1', 'actuator.dc-motor', x + 8, row - 1)
    .add('sv1', 'actuator.servo', 10, 6, {}, { flipped: false })
    .wire('q1.D', 'q2.D')
    .wire('q3.D', 'q4.D')
    .wire('m1.+', 'q1.D', [{ x: x + 4, y: row - 1 }])
    .wire('m1.-', 'q3.D', [{ x: x + 18, y: row - 1 }])
    .wire('q1.G', 'q2.G')
    .wire('q3.G', 'q4.G')
    .wire('q1.G', `${UNO_ID}.D5`, [{ x: x - 2, y: row - 6 }, { x: x - 2, y: row + 10 }, { x: 18, y: row + 10 }])
    .wire('q3.G', `${UNO_ID}.D6`, [{ x: x + 24, y: row - 6 }, { x: x + 24, y: row + 12 }, { x: 16, y: row + 12 }])
    .wire('q1.S', 'q3.S', [{ x: x + 4, y: row - 12 }, { x: x + 18, y: row - 12 }])
    .wire('vm.+', 'q3.S', [{ x: RIGHT_X + 34, y: row - 12 }, { x: x + 18, y: row - 12 }])
    .wire('q2.S', 'q4.S', [{ x: x + 4, y: row + 10 }, { x: x + 18, y: row + 10 }])
    .wire('vm.-', 'q4.S', [{ x: RIGHT_X + 34, y: row + 10 }, { x: x + 18, y: row + 10 }])
    .wire('vm.-', `${UNO_ID}.GND`, [{ x: RIGHT_X + 34, y: 40 }, { x: BOTTOM.gnd, y: 40 }])
    .wire('sv1.SIG', `${UNO_ID}.D9`, [{ x: 10, y: 10 }, { x: 10, y: 10 }])
    .wire('sv1.VCC', `${UNO_ID}.5V`, [{ x: 8, y: 8 }, { x: -4, y: 8 }, { x: -4, y: 38 }, { x: BOTTOM.v5, y: 38 }])
    .wire('sv1.GND', `${UNO_ID}.GND2`, [{ x: 0, y: 6 }])
    .build();
}

const puenteH: PracticeProject = {
  id: 'servo-y-puente-h',
  level: 'avanzado',
  title: 'Control de servo y motor con puente H',
  summary: 'Un puente H de cuatro MOSFET hace girar un motor en los dos sentidos, y un servo apunta a 0°, 90° y 180°.',
  concepts: ['Puente H', 'MOSFET', 'Servomotor', 'Sentido de giro'],
  explanation: [
    'Para invertir el giro de un motor de continua hay que invertir su polaridad. El **puente H** lo hace con cuatro interruptores (aquí MOSFET): dos arriba (P, conducen con la puerta a 0 V) y dos abajo (N, conducen con la puerta a 5 V).',
    'Las puertas de cada rama están unidas: con el pin 5 en LOW el borne izquierdo del motor va a +5 V, y con HIGH, a GND. Así una rama nunca cierra a la vez sus dos MOSFET (sería un cortocircuito).',
    'Adelante: pin 5 LOW y pin 6 HIGH. Atrás: al revés. Con los dos en HIGH los dos bornes van a GND y el motor **frena**.',
    'El **servo** no gira sin parar: se coloca en el ángulo que indica el ancho de un pulso que llega cada 20 ms (0,5 ms = 0°, 2,4 ms = 180°).',
  ],
  steps: [RUN_STEPS, 'Observa el motor: gira 2 s en un sentido, se frena y gira 2 s en el otro.', 'El servo cambia de posición a la vez.'],
  expected: 'El motor gira hacia delante, se para y gira hacia atrás; el servo va a 0°, 90° y 180°.',
  variations: [{ text: 'Usa `analogWrite()` en uno de los pines para regular la velocidad del motor con PWM.' }],
  code: { language: 'arduino-cpp', text: puenteIno },
  project: practiceProject('servo-y-puente-h', 'Servo y puente H', { kind: 'arduino', circuit: puenteCircuit(), simulation: REALTIME, code: [arduinoProgram(UNO_ID, 'Puente H', puenteIno, puenteHex)] }),
  checks: [
    {
      kind: 'arduino',
      label: 'Adelante, freno y atrás',
      steps: [
        { run: 0.5 },
        { run: 1.2 },
        { expectActuator: 'm1', range: between(100, 1e6) },
        { expectSerial: 'Adelante' },
        { run: 1.7 },
        { run: 0.5 },
        { expectActuator: 'm1', range: between(-60, 60) },
        { expectPin: 'D5', level: 'high' },
        { expectPin: 'D6', level: 'high' },
        { run: 0.6 },
        { run: 1.2 },
        { expectActuator: 'm1', range: between(-1e6, -100) },
        { expectSerial: 'Atras' },
      ],
    },
  ],
};

// ───────────────────────── Arranque y paro en PLC ─────────────────────────

const arranqueParo: PracticeProject = {
  id: 'arranque-paro-plc',
  level: 'avanzado',
  title: 'Arranque y paro de un motor en PLC (Ladder)',
  summary: 'El circuito de mando más usado en la industria, en lenguaje Ladder: marcha con enclavamiento, paro y relé térmico.',
  concepts: ['PLC', 'Ladder', 'Enclavamiento'],
  explanation: [
    'El pulsador de **marcha** solo está cerrado mientras se pulsa. Para que el motor siga en marcha al soltarlo, un contacto del propio motor se pone en paralelo con la marcha: es el **enclavamiento** (o autorretención).',
    'El **paro** y el **relé térmico** son contactos normalmente cerrados (NC) en serie: si se pulsa el paro o salta el térmico por sobrecarga, la línea se abre y el motor se para.',
    'Se usan contactos NC por seguridad: si se rompe un cable del paro, el motor se para (fallo seguro).',
  ],
  steps: ['Pulsa **RUN** para arrancar el PLC.', 'Pulsa **Marcha**: el motor arranca y se queda en marcha al soltar.', 'Pulsa **Paro**. Arranca de nuevo y activa el **disparo del relé térmico**: se enciende el piloto de avería.'],
  expected: 'El motor arranca con Marcha, se mantiene solo y se para con Paro o con el térmico.',
  variations: [{ text: 'Añade un segundo pulsador de marcha en otro sitio de la máquina (en paralelo con el primero).' }],
  project: practiceProject('arranque-paro-plc', 'Arranque y paro', { kind: 'plc', plc: startStopProgram('ld', { rungs: START_STOP_LADDER }) }),
  checks: [
    { kind: 'plc', label: 'Marcha con enclavamiento y paro', steps: START_STOP_STEPS },
    { kind: 'plc', label: 'El relé térmico para el motor y enciende la avería', steps: THERMAL_TRIP_STEPS },
  ],
};

// ───────────────────────── Oscilador de puente de Wien ─────────────────────────

const FWIEN = 1 / (2 * Math.PI * 10_000 * 16e-9);

const wien: PracticeProject = {
  id: 'oscilador-puente-wien',
  level: 'avanzado',
  title: 'Oscilador de puente de Wien',
  summary: 'Un operacional y una red RC generan una onda senoidal de 1 kHz sin ninguna entrada.',
  concepts: ['Oscilador senoidal', 'Realimentación positiva', 'Criterio de Barkhausen'],
  explanation: [
    'La red de Wien (R y C en serie, y R y C en paralelo) lleva a la entrada `+` un tercio de la salida, sin desfase, solo a una frecuencia: `f = 1 / (2π · R · C) ≈ 1 kHz`.',
    'Si el amplificador tiene una ganancia de exactamente 3, la señal se mantiene: es el **criterio de Barkhausen**. Con menos se apaga; con más crece hasta saturarse.',
    'Aquí la ganancia empieza en `1 + 28k/10k = 3,8` para que la oscilación arranque. Al crecer, los diodos D1 y D2 conducen, puentean R4 y bajan la ganancia hacia 3: la amplitud se estabiliza sola.',
    'D3, C3 y R5 forman un **detector de pico**: VM2 marca la amplitud.',
  ],
  steps: ['El análisis está en **Transitorio** (40 ms).', 'Simula: la oscilación nace de una pequeña tensión inicial en C1 y crece hasta estabilizarse.', 'Mide el periodo en la gráfica (unos 1 ms).'],
  expected: `Una senoide de unos **${Math.round(FWIEN)} Hz** que crece y se estabiliza con varios voltios de amplitud.`,
  variations: [{ text: 'Quita los diodos D1 y D2: la amplitud crece hasta la saturación y la onda se recorta.' }],
  project: practiceProject('oscilador-puente-wien', 'Oscilador de Wien', {
    kind: 'analog',
    circuit: dualSupply(new CircuitBuilder(), -20, 4)
      .add('u1', 'analog.opamp', 16, 0)
      .add('rs', 'passive.resistor', 30, -12, { resistance: 10_000 }, { ref: 'R1' })
      .add('cs', 'passive.capacitor', 22, -12, { capacitance: 16e-9, initialVoltage: 0.1 }, { ref: 'C1' })
      .add('rp', 'passive.resistor', 6, 1, { resistance: 10_000 }, { ...DOWN, ref: 'R2' })
      .add('cp', 'passive.capacitor', 2, 1, { capacitance: 16e-9 }, { ...DOWN, ref: 'C2' })
      .add('rg', 'passive.resistor', 12, 8, { resistance: 10_000 }, { ...DOWN, ref: 'R3' })
      .add('rf', 'passive.resistor', 16, -6, { resistance: 18_000 }, { ref: 'R4' })
      .add('rd', 'passive.resistor', 26, -6, { resistance: 10_000 }, { ref: 'R6' })
      .add('d1', 'semiconductor.diode', 26, -3, { model: '1N4148' })
      .add('d2', 'semiconductor.diode', 32, -9, { model: '1N4148' }, { rotation: 180 })
      .add('vm1', 'instrument.voltmeter', 38, 0, {}, DOWN)
      .add('d3', 'semiconductor.diode', 42, 0, { model: '1N4148' })
      .add('c3', 'passive.capacitor', 50, 0, { capacitance: 1e-6 }, DOWN)
      .add('r5', 'passive.resistor', 54, 0, { resistance: 100_000 }, DOWN)
      .add('vm2', 'instrument.voltmeter', 58, 0, {}, DOWN)
      .wire('u1.OUT', 'rs.2', [{ x: 36, y: 0 }, { x: 36, y: -12 }])
      .chain('rs.1', 'cs.2')
      .wire('cs.1', 'u1.IN+', [{ x: 10, y: -12 }, { x: 10, y: 1 }])
      .wire('rp.1', 'u1.IN+')
      .chain('cp.1', 'rp.1')
      .wire('rp.2', 'gnd.G', [{ x: 6, y: 16 }, { x: -16, y: 16 }, { x: -16, y: 11 }])
      .wire('cp.2', 'rp.2')
      .wire('u1.IN-', 'rg.1', [{ x: 12, y: -1 }])
      .wire('rg.2', 'rp.2', [{ x: 12, y: 16 }])
      .wire('rf.1', 'u1.IN-', [{ x: 14, y: -6 }, { x: 14, y: -1 }])
      .chain('rf.2', 'rd.1')
      .wire('rd.2', 'u1.OUT', [{ x: 36, y: -6 }])
      .wire('d1.A', 'rd.1', [{ x: 24, y: -3 }, { x: 24, y: -6 }])
      .wire('d1.K', 'rd.2', [{ x: 34, y: -3 }, { x: 34, y: -6 }])
      .wire('d2.A', 'rd.2', [{ x: 34, y: -9 }, { x: 34, y: -6 }])
      .wire('d2.K', 'rd.1', [{ x: 24, y: -9 }, { x: 24, y: -6 }])
      .chain('u1.OUT', 'vm1.+')
      .wire('vm1.-', 'rp.2', [{ x: 38, y: 16 }])
      .wire('u1.OUT', 'd3.A', [{ x: 38, y: 0 }])
      .chain('d3.K', 'c3.1', 'r5.1', 'vm2.+')
      .chain('vm2.-', 'r5.2', 'c3.2')
      .wire('c3.2', 'vm1.-', [{ x: 50, y: 16 }, { x: 38, y: 16 }])
      .wire('u1.V+', 'vp.+', [{ x: 19, y: -16 }, { x: -20, y: -16 }])
      .wire('u1.V-', 'vn.-', [{ x: 19, y: 20 }, { x: -20, y: 20 }])
      .build(),
    simulation: { analysis: 'tran', tran: { step: 5e-6, stop: 0.04 } },
  }),
  engine: 'ngspice',
  checks: [
    { kind: 'reading', label: 'El detector de pico marca varios voltios de amplitud', component: 'vm2', at: 0.03, range: between(6, 11) },
    { kind: 'reading', label: 'La amplitud ya es estable', component: 'vm2', at: 0.04, range: between(6, 11) },
  ],
};

// ───────────────────────── Generador de onda triangular y cuadrada ─────────────────────────

const FTRI = 20_000 / (4 * 10_000 * 10_000 * 100e-9);

const generador: PracticeProject = {
  id: 'generador-triangular-cuadrada',
  level: 'avanzado',
  title: 'Generador de onda triangular y cuadrada',
  summary: 'Un comparador con histéresis y un integrador se alimentan el uno al otro: salen dos ondas de 500 Hz.',
  concepts: ['Disparador de Schmitt', 'Integrador', 'Generador de funciones'],
  explanation: [
    '**U1** es un comparador con realimentación positiva (disparador de Schmitt): su salida está saturada a +12 o −12 V y solo cambia cuando la triangular cruza ±`Vsat · R1/R2` ≈ ±6 V.',
    '**U2** es un integrador: con la entrada a tensión constante, su salida cambia a velocidad constante (`Vsat / (R3 · C1)` voltios por segundo). Una cuadrada a la entrada da una **triangular** a la salida.',
    'Cuando la triangular llega a un umbral, el comparador cambia y la rampa se invierte. Frecuencia: `f = R2 / (4 · R1 · R3 · C1) = 500 Hz`.',
  ],
  steps: ['El análisis está en **Transitorio** (10 ms).', 'Simula y compara VM1 (cuadrada) y VM2 (triangular).'],
  expected: `Una cuadrada de ±12 V y una triangular de unos ±6 V, las dos de **${FTRI} Hz**.`,
  variations: [{ text: 'Cambia C1 a 47 nF: la frecuencia sube a unos 1,06 kHz.' }, { text: 'Cambia R1 a 15 kΩ: la triangular crece hasta ±9 V y la frecuencia baja.' }],
  project: practiceProject('generador-triangular-cuadrada', 'Generador triangular y cuadrada', {
    kind: 'analog',
    circuit: dualSupply(new CircuitBuilder(), -20, 4)
      .add('u1', 'analog.opamp', 4, 0)
      .add('r1', 'passive.resistor', -2, 6, { resistance: 10_000 }, { ...UP, ref: 'R1' })
      .add('r2', 'passive.resistor', 4, -6, { resistance: 20_000 })
      .add('r3', 'passive.resistor', 16, 0, { resistance: 10_000 })
      .add('c1', 'passive.capacitor', 24, -6, { capacitance: 100e-9, initialVoltage: 1 })
      .add('u2', 'analog.opamp', 24, 1)
      .add('vm1', 'instrument.voltmeter', 14, 2, {}, DOWN)
      .add('vm2', 'instrument.voltmeter', 36, 1, {}, DOWN)
      .wire('u1.IN-', 'vm1.-', [{ x: 2, y: -1 }, { x: 2, y: 12 }, { x: 14, y: 12 }])
      .wire('u1.IN+', 'r2.1', [{ x: 2, y: 1 }, { x: 2, y: 2 }, { x: 0, y: 2 }, { x: 0, y: -6 }])
      .wire('r2.2', 'u1.OUT', [{ x: 11, y: -6 }])
      .wire('r1.2', 'r2.1', [{ x: -2, y: -6 }])
      .wire('r1.1', 'u2.OUT', [{ x: -2, y: 16 }, { x: 34, y: 16 }, { x: 34, y: 1 }])
      .chain('u1.OUT', 'r3.1')
      .wire('u1.OUT', 'vm1.+', [{ x: 14, y: 0 }])
      .wire('r3.2', 'u2.IN-', [{ x: 22, y: 0 }])
      .wire('c1.1', 'r3.2', [{ x: 22, y: -6 }, { x: 22, y: 0 }])
      .wire('c1.2', 'u2.OUT', [{ x: 31, y: -6 }])
      .chain('u2.OUT', 'vm2.+')
      .wire('u2.IN+', 'vm1.-', [{ x: 22, y: 2 }, { x: 22, y: 12 }, { x: 14, y: 12 }])
      .wire('vm2.-', 'vm1.-', [{ x: 36, y: 12 }, { x: 14, y: 12 }])
      .wire('vm1.-', 'gnd.G', [{ x: 14, y: 14 }, { x: -16, y: 14 }, { x: -16, y: 11 }])
      .wire('u1.V+', 'vp.+', [{ x: 7, y: -10 }, { x: -20, y: -10 }])
      .wire('u2.V+', 'vp.+', [{ x: 27, y: -10 }, { x: -20, y: -10 }])
      .wire('u1.V-', 'vn.-', [{ x: 7, y: 20 }, { x: -20, y: 20 }])
      .wire('u2.V-', 'vn.-', [{ x: 27, y: 20 }, { x: -20, y: 20 }])
      .build(),
    simulation: { analysis: 'tran', tran: { step: 5e-6, stop: 0.01 } },
  }),
  engine: 'ngspice',
  checks: [
    { kind: 'reading', label: 'Cuadrada en +12 V', component: 'vm1', at: 0.0084, range: between(10, 13) },
    { kind: 'reading', label: 'Cuadrada en −12 V medio periodo después', component: 'vm1', at: 0.0094, range: between(-13, -10) },
    { kind: 'reading', label: 'La triangular baja hasta unos −6 V', component: 'vm2', at: 0.0088, range: between(-7, -4) },
    { kind: 'reading', label: 'La triangular sube hasta unos +6 V', component: 'vm2', at: 0.0098, range: between(4, 7) },
  ],
};

// ───────────────────────── Seguidor de luz ─────────────────────────

function seguidorCircuit() {
  const b = addUno(new CircuitBuilder());
  analogDivider(b, 0, 0, { id: 'r1', type: 'passive.resistor', props: { resistance: 10_000 } }, { id: 'ldr1', type: 'sensor.ldr', props: { lux: 100 } });
  analogDivider(b, 2, 1, { id: 'r2', type: 'passive.resistor', props: { resistance: 10_000 } }, { id: 'ldr2', type: 'sensor.ldr', props: { lux: 100 } });
  return b
    .add('sv1', 'actuator.servo', RIGHT_X, 6)
    .wire('sv1.SIG', `${UNO_ID}.D9`, [{ x: 10, y: 10 }])
    .wire('sv1.VCC', `${UNO_ID}.5V`, [{ x: RIGHT_X - 2, y: 8 }, { x: RIGHT_X - 2, y: 4 }, { x: -4, y: 4 }, { x: -4, y: 38 }, { x: BOTTOM.v5, y: 38 }])
    .wire('sv1.GND', `${UNO_ID}.GND2`, [{ x: RIGHT_X - 4, y: 6 }, { x: RIGHT_X - 4, y: 2 }, { x: 0, y: 2 }])
    .build();
}

const seguidor: PracticeProject = {
  id: 'seguidor-de-luz',
  level: 'avanzado',
  title: 'Seguidor de luz con dos LDR y servo',
  summary: 'Un servo gira hacia donde hay más luz, como un panel solar que sigue al sol.',
  concepts: ['Control en lazo cerrado', 'Zona muerta', 'Servo'],
  explanation: [
    'Cada LDR está en un divisor: cuanta más luz, más tensión en su entrada analógica (A0 la izquierda, A2 la derecha).',
    'El programa compara las dos lecturas y mueve el servo un grado hacia el lado más iluminado cada 20 ms. Cuando las dos reciben lo mismo, el servo se queda quieto: es un **lazo cerrado**.',
    'La **zona muerta** (15 unidades) evita que el servo tiemble por diferencias pequeñas.',
  ],
  steps: [RUN_STEPS, 'Sube la luz de `LDR1` (izquierda) a 1000 lx: el ángulo sube hacia 180°.', 'Iguala las dos LDR: el servo se queda donde esté.'],
  expected: 'Con más luz a la izquierda el ángulo sube hasta 180°; con más luz a la derecha baja hasta 0°.',
  variations: [{ text: 'Haz que el paso sea proporcional a la diferencia: el servo irá más rápido cuanto mayor sea.' }],
  code: { language: 'arduino-cpp', text: seguidorIno },
  project: practiceProject('seguidor-de-luz', 'Seguidor de luz', { kind: 'arduino', circuit: seguidorCircuit(), simulation: REALTIME, code: [arduinoProgram(UNO_ID, 'Seguidor de luz', seguidorIno, seguidorHex)] }),
  checks: [
    { kind: 'arduino', label: 'Con la misma luz el servo se queda en 90°', steps: [{ run: 1 }, { expectSerialValue: between(88, 92) }] },
    { kind: 'arduino', label: 'Más luz a la izquierda: gira hasta 180°', steps: [{ sensor: 'ldr1', value: 1000 }, { sensor: 'ldr2', value: 10 }, { run: 3 }, { expectSerialValue: between(170, 180) }] },
    { kind: 'arduino', label: 'Más luz a la derecha: gira hacia 0°', steps: [{ sensor: 'ldr1', value: 10 }, { sensor: 'ldr2', value: 1000 }, { run: 3 }, { expectSerialValue: between(0, 10) }] },
  ],
};

// ───────────────────────── Ventilador con DHT11 y relé ─────────────────────────

function ventiladorCircuit() {
  const pins = [2, 7];
  const rowDht = rowOf(2, pins);
  const rowRele = rowOf(7, pins) - 4;
  return addUno(new CircuitBuilder())
    .add('dht1', 'sensor.dht11', RIGHT_X + 6, rowDht, { temperature: 22, humidity: 50 }, { rotation: 90 })
    .wire('dht1.DATA', `${UNO_ID}.D2`, [{ x: 24, y: rowDht + 2 }])
    .wire('dht1.VCC', `${UNO_ID}.5V`, [{ x: RIGHT_X - 4, y: rowDht }, { x: RIGHT_X - 4, y: 36 }, { x: BOTTOM.v5, y: 36 }])
    .wire('dht1.GND', `${UNO_ID}.GND`, [{ x: RIGHT_X - 2, y: rowDht + 4 }, { x: RIGHT_X - 2, y: 38 }, { x: BOTTOM.gnd, y: 38 }])
    .add('k1', 'electromechanical.relay-module', RIGHT_X + 4, rowRele)
    .wire('k1.IN', `${UNO_ID}.D7`, [{ x: 14, y: rowRele + 4 }])
    .wire('k1.VCC', 'dht1.VCC', [{ x: RIGHT_X - 4, y: rowRele }])
    .wire('k1.GND', 'dht1.GND', [{ x: RIGHT_X - 2, y: rowRele + 2 }])
    .add('v2', 'power.dc-voltage', RIGHT_X + 28, rowRele, { voltage: 12 }, { ref: 'V12' })
    .add('m1', 'actuator.dc-motor', RIGHT_X + 16, rowRele - 6)
    .wire('k1.COM', 'v2.+', [{ x: RIGHT_X + 14, y: rowRele + 2 }, { x: RIGHT_X + 14, y: rowRele - 2 }, { x: RIGHT_X + 28, y: rowRele - 2 }])
    .wire('k1.NO', 'm1.+', [{ x: RIGHT_X + 16, y: rowRele }])
    .wire('m1.-', 'v2.-', [{ x: RIGHT_X + 24, y: rowRele - 6 }, { x: RIGHT_X + 24, y: rowRele + 8 }, { x: RIGHT_X + 28, y: rowRele + 8 }])
    .wire('v2.-', 'dht1.GND', [{ x: RIGHT_X + 28, y: 38 }, { x: RIGHT_X - 2, y: 38 }])
    .build();
}

const ventilador: PracticeProject = {
  id: 'ventilador-dht11-rele',
  level: 'avanzado',
  title: 'Control de temperatura con DHT11, relé y ventilador',
  summary: 'Un termostato: por encima de 28 °C el Arduino activa un relé que enciende un ventilador de 12 V.',
  concepts: ['Termostato', 'Histéresis', 'Relé', 'DHT11'],
  explanation: [
    'El **DHT11** mide temperatura y humedad y las envía en 40 bits por un solo cable. El programa implementa ese protocolo midiendo la duración de cada pulso.',
    'Un pin de Arduino no puede mover un ventilador de 12 V: el **módulo de relé** (que lleva su transistor y su diodo) conmuta el circuito de potencia, aislado del de mando.',
    'El control es **todo/nada con histéresis**: se enciende a 28 °C y se apaga por debajo de 26 °C. Sin esa diferencia, cerca de 28 °C el relé conmutaría sin parar y se desgastaría.',
  ],
  steps: [RUN_STEPS, 'Sube la temperatura del DHT11 a 30 °C: el relé se activa y el ventilador gira.', 'Bájala a 27 °C (sigue encendido por la histéresis) y luego a 25 °C.'],
  expected: 'A 22 °C el ventilador está parado; a 30 °C gira; a 27 °C sigue girando; a 25 °C se apaga y el ventilador se frena por inercia en unos segundos.',
  variations: [{ text: 'Usa también la humedad: enciende el ventilador si pasa del 70 % aunque no haga calor.' }],
  code: { language: 'arduino-cpp', text: ventiladorIno },
  project: practiceProject('ventilador-dht11-rele', 'Ventilador con DHT11', { kind: 'arduino', circuit: ventiladorCircuit(), simulation: REALTIME, code: [arduinoProgram(UNO_ID, 'Ventilador', ventiladorIno, ventiladorHex)] }),
  checks: [
    {
      kind: 'arduino',
      label: 'Termostato con histéresis',
      steps: [
        { run: 1.3 },
        { expectSerial: 'Ventilador OFF' },
        { expectSerialValue: between(22, 22) },
        { sensor: 'dht1:t', value: 30 },
        { run: 1.2 },
        { run: 0.5 },
        { expectActuator: 'm1', range: between(1000, 1e6) },
        { sensor: 'dht1:t', value: 27 },
        { run: 1.2 },
        { run: 0.5 },
        { expectActuator: 'm1', range: between(1000, 1e6) },
        { sensor: 'dht1:t', value: 25 },
        { run: 1.2 },
        { expectSerial: 'Ventilador OFF' },
        { expectPin: 'D7', level: 'low' },
        { run: 4 },
        { run: 0.5 },
        { expectActuator: 'm1', range: between(-10, 400) },
      ],
    },
  ],
};

// ───────────────────────── Máquina expendedora (máquina de estados) ─────────────────────────

function expendedoraCircuit() {
  return new CircuitBuilder()
    .add('clk', 'logic.clock', 0, 14, { frequency: 2 }, { ref: 'MONEDA' })
    .add('c', 'logic.input', 0, 0, { value: '1' }, { ref: 'C' })
    .add('ff0', 'logic.d-flipflop', 50, 0)
    .add('ff1', 'logic.d-flipflop', 50, 12)
    .add('x0', 'logic.xor', 14, 0)
    .add('a0', 'logic.and', 14, 6)
    .add('x1', 'logic.xor', 24, 11)
    .add('v', 'logic.and', 14, 20)
    .add('nv', 'logic.not', 24, 21)
    .add('d0', 'logic.and', 38, 1)
    .add('d1', 'logic.and', 38, 12)
    .add('pq0', 'logic.probe', 64, -4, {}, { ref: 'Q0' })
    .add('pq1', 'logic.probe', 64, 8, {}, { ref: 'Q1' })
    .add('pv', 'logic.probe', 40, 28, {}, { ref: 'PRODUCTO' })
    .wire('c.Y', 'x0.B', [{ x: 8, y: 0 }, { x: 8, y: 2 }])
    .wire('c.Y', 'a0.B', [{ x: 8, y: 0 }, { x: 8, y: 8 }])
    .wire('ff0.Q', 'x0.A', [{ x: 60, y: 0 }, { x: 60, y: -6 }, { x: 10, y: -6 }, { x: 10, y: 0 }])
    .wire('ff0.Q', 'a0.A', [{ x: 60, y: -6 }, { x: 11, y: -6 }, { x: 11, y: 6 }])
    .wire('ff0.Q', 'pq0.A', [{ x: 60, y: -4 }])
    .wire('a0.Y', 'x1.A', [{ x: 21, y: 7 }, { x: 21, y: 11 }])
    .wire('ff1.Q', 'x1.B', [{ x: 62, y: 12 }, { x: 62, y: 24 }, { x: 22, y: 24 }, { x: 22, y: 13 }])
    .wire('ff1.Q', 'pq1.A', [{ x: 62, y: 8 }])
    .wire('ff0.Q', 'v.A', [{ x: 60, y: -6 }, { x: 6, y: -6 }, { x: 6, y: 20 }])
    .wire('ff1.Q', 'v.B', [{ x: 62, y: 26 }, { x: 10, y: 26 }, { x: 10, y: 22 }])
    .wire('v.Y', 'nv.A')
    .wire('v.Y', 'pv.A', [{ x: 21, y: 28 }])
    .wire('x0.Y', 'd0.A', [{ x: 36, y: 1 }])
    .wire('nv.Y', 'd0.B', [{ x: 32, y: 21 }, { x: 32, y: 3 }])
    .wire('x1.Y', 'd1.A', [{ x: 34, y: 12 }])
    .wire('nv.Y', 'd1.B', [{ x: 32, y: 14 }])
    .wire('d0.Y', 'ff0.D', [{ x: 46, y: 2 }, { x: 46, y: 0 }])
    .wire('d1.Y', 'ff1.D', [{ x: 46, y: 13 }, { x: 46, y: 12 }])
    .wire('clk.Y', 'ff0.CLK', [{ x: 48, y: 14 }, { x: 48, y: 4 }])
    .wire('clk.Y', 'ff1.CLK', [{ x: 48, y: 16 }])
    .build();
}

const stateAt = (t: number, q1: 0 | 1, q0: 0 | 1, vend: 0 | 1) => [
  { kind: 'logic' as const, label: `A los ${t} s, Q1 Q0 = ${q1}${q0}`, component: 'pq0', at: t, value: q0 },
  { kind: 'logic' as const, label: `A los ${t} s, Q1 = ${q1}`, component: 'pq1', at: t, value: q1 },
  { kind: 'logic' as const, label: `A los ${t} s, PRODUCTO = ${vend}`, component: 'pv', at: t, value: vend },
];

const expendedora: PracticeProject = {
  id: 'maquina-expendedora',
  level: 'avanzado',
  title: 'Máquina de estados: máquina expendedora',
  summary: 'Una máquina de estados con dos biestables cuenta monedas y entrega el producto a la tercera.',
  concepts: ['Máquina de estados', 'Lógica secuencial', 'Diseño síncrono'],
  explanation: [
    'El producto cuesta tres monedas. La máquina tiene cuatro **estados**, guardados en dos biestables D (`Q1 Q0`): 00 sin monedas, 01 una, 10 dos y 11 «entregar producto».',
    'En cada pulso de reloj (`MONEDA`), si la entrada `C` está a 1 se pasa al estado siguiente: `estado + 1`. Del estado 11 se vuelve siempre a 00, haya moneda o no.',
    'La **lógica del siguiente estado** es un sumador de 1 bit con acarreo: `D0 = Q0 ⊕ C` y `D1 = Q1 ⊕ (Q0 · C)`, con una AND que fuerza 00 desde el estado 11. La salida `PRODUCTO = Q1 · Q0` solo depende del estado: es una máquina de **Moore**.',
  ],
  steps: ['Elige el análisis **Digital** y simula 4 s.', 'Mira el cronograma: Q1 Q0 cuenta 00, 01, 10, 11 y `PRODUCTO` se activa en el 11.', 'Pon `C` a 0: aunque llegue el reloj, el estado no cambia.'],
  expected: 'Con monedas cada 0,5 s, el estado avanza 00 → 01 → 10 → 11 (producto) → 00…',
  variations: [{ text: 'Añade una entrada de «devolver» que lleve la máquina a 00 desde cualquier estado.' }, { text: 'Cambia el precio a dos monedas: el estado 10 pasa a ser el de entrega.' }],
  project: practiceProject('maquina-expendedora', 'Máquina expendedora', { kind: 'digital', circuit: expendedoraCircuit(), simulation: { analysis: 'digital', digital: { stop: 4 } } }),
  checks: [...stateAt(0.1, 0, 0, 0), ...stateAt(0.4, 0, 1, 0), ...stateAt(0.9, 1, 0, 0), ...stateAt(1.4, 1, 1, 1), ...stateAt(1.9, 0, 0, 0)],
};

// ───────────────────────── Banda transportadora en PLC ─────────────────────────

const CONVEYOR_ST = `PROGRAM banda
VAR
  marcha AT %IX0.0 : BOOL; (* Pulsador de marcha (NA) *)
  paro AT %IX0.1 : BOOL; (* Pulsador de paro (NC) *)
  s_final AT %IX0.2 : BOOL; (* Hay una caja al final de la banda *)
  motor AT %QX0.0 : BOOL; (* Motor de la banda *)
  brazo AT %QX0.1 : BOOL; (* Brazo de recogida *)
  lote AT %QX0.2 : BOOL; (* Piloto de lote completo *)
  en_marcha : BOOL;
  recogida : F_TRIG; (* La caja deja el sensor: ya está recogida *)
  cajas : CTU;
END_VAR

(* Marcha con enclavamiento; se para con el paro o al completar el lote. *)
en_marcha := (marcha OR en_marcha) AND paro AND NOT cajas.Q;

(* Con una caja al final, la banda se detiene y el brazo la recoge. *)
motor := en_marcha AND NOT s_final;
brazo := en_marcha AND s_final;

(* Cuenta las recogidas cuando la caja deja el sensor; un lote son 5 cajas.
   La marcha empieza un lote nuevo. *)
recogida(CLK := s_final);
cajas(CU := recogida.Q, R := marcha AND cajas.Q, PV := 5);
lote := cajas.Q;
END_PROGRAM
`;

const CONVEYOR_VARS: PlcProgram['variables'] = [
  { name: 'marcha', type: 'BOOL', address: '%IX0.0', comment: 'Pulsador de marcha (NA)' },
  { name: 'paro', type: 'BOOL', address: '%IX0.1', comment: 'Pulsador de paro (NC)' },
  { name: 's_final', type: 'BOOL', address: '%IX0.2', comment: 'Caja al final de la banda' },
  { name: 'motor', type: 'BOOL', address: '%QX0.0', comment: 'Motor de la banda' },
  { name: 'brazo', type: 'BOOL', address: '%QX0.1', comment: 'Brazo de recogida' },
  { name: 'lote', type: 'BOOL', address: '%QX0.2', comment: 'Piloto de lote completo' },
];

const banda: PracticeProject = {
  id: 'banda-transportadora-plc',
  level: 'avanzado',
  title: 'Banda transportadora en PLC',
  summary: 'El PLC mueve la banda, la detiene cuando llega una caja, activa el brazo que la recoge y cuenta lotes de 5.',
  concepts: ['PLC', 'Sensores', 'Contador CTU', 'Flanco F_TRIG'],
  explanation: [
    'Un alimentador deja cajas al principio de la banda. Tardan 5 s en llegar al final, donde un **sensor** las detecta.',
    'Con una caja delante del sensor, el programa para el motor y activa el **brazo**. El brazo necesita 1 s para recogerla; si la banda siguiera en marcha, la caja se caería.',
    'Cada recogida se cuenta con un **flanco de bajada** del sensor (`F_TRIG`: la caja deja el sensor cuando el brazo termina; un solo ciclo de scan por caja) y un contador `CTU`. Al llegar a 5 se enciende el piloto de lote y la banda se para hasta la siguiente marcha.',
  ],
  steps: ['Pulsa **RUN** y luego **Marcha**.', 'Observa cómo la banda se para con cada caja y el brazo la recoge.', 'Tras 5 cajas se enciende el piloto de lote. Pulsa Marcha para empezar otro.'],
  expected: 'Cada caja llega al final, la banda se para, el brazo la recoge y la banda sigue. Con 5 cajas, lote completo y parada. No se cae ninguna caja.',
  variations: [{ text: 'Añade un retardo (TON) de 2 s antes de rearrancar la banda tras cada recogida.' }, { text: 'Cambia el lote a 10 cajas.' }],
  project: practiceProject('banda-transportadora-plc', 'Banda transportadora', { kind: 'plc', plc: plcProgram('conveyor', CONVEYOR_ST, CONVEYOR_VARS) }),
  checks: [
    {
      kind: 'plc',
      label: 'Recoge cada caja sin que se caiga ninguna',
      steps: [
        { run: 100 },
        { expectOutput: 0, on: false },
        ...pulse(0),
        { expectOutput: 0, on: true },
        { run: 5000 },
        { expectOutput: 0, on: false },
        { expectOutput: 1, on: true },
        { run: 1200 },
        { expectState: 'delivered', range: between(1, 1) },
        { expectOutput: 0, on: true },
        { run: 30_000 },
        { expectState: 'fallen', range: between(0, 0) },
      ],
    },
    {
      kind: 'plc',
      label: 'Con 5 cajas se completa el lote y la banda se para',
      steps: [...pulse(0), { run: 60_000 }, { expectState: 'delivered', range: between(5, 5) }, { expectOutput: 2, on: true }, { expectOutput: 0, on: false }, { expectState: 'fallen', range: between(0, 0) }],
    },
  ],
};

// ───────────────────────── Llenado de tanque en PLC ─────────────────────────

const TANK_ST = `PROGRAM llenado
VAR
  marcha AT %IX0.0 : BOOL; (* Pulsador de marcha (NA) *)
  paro AT %IX0.1 : BOOL; (* Pulsador de paro (NC) *)
  nivel_bajo AT %IX0.2 : BOOL; (* 1 si el agua llega al 20 % *)
  nivel_alto AT %IX0.3 : BOOL; (* 1 si el agua llega al 80 % *)
  bomba AT %QX0.0 : BOOL;
  alarma AT %QX0.2 : BOOL;
  en_marcha : BOOL;
  T_alarma : TON;
END_VAR

en_marcha := (marcha OR en_marcha) AND paro;

(* Arranca la bomba cuando el agua baja del nivel bajo y la para al llegar al alto. *)
IF NOT en_marcha OR nivel_alto THEN
  bomba := FALSE;
ELSIF NOT nivel_bajo THEN
  bomba := TRUE;
END_IF;

(* Alarma: la bomba lleva 30 s en marcha sin llegar al nivel bajo (bomba averiada o fuga). *)
T_alarma(IN := bomba AND NOT nivel_bajo, PT := T#30s);
alarma := T_alarma.Q;
END_PROGRAM
`;

const TANK_VARS: PlcProgram['variables'] = [
  { name: 'marcha', type: 'BOOL', address: '%IX0.0', comment: 'Pulsador de marcha (NA)' },
  { name: 'paro', type: 'BOOL', address: '%IX0.1', comment: 'Pulsador de paro (NC)' },
  { name: 'nivel_bajo', type: 'BOOL', address: '%IX0.2', comment: 'Sensor de nivel bajo (20 %)' },
  { name: 'nivel_alto', type: 'BOOL', address: '%IX0.3', comment: 'Sensor de nivel alto (80 %)' },
  { name: 'bomba', type: 'BOOL', address: '%QX0.0', comment: 'Bomba de llenado' },
  { name: 'alarma', type: 'BOOL', address: '%QX0.2', comment: 'Alarma' },
];

/** Abre el consumo, pulsa marcha y comprueba el nivel cada 2 s durante un minuto. */
const TANK_STEPS: PlcStep[] = [
  { operate: 4, on: true },
  ...pulse(0),
  { expectOutput: 0, on: true },
  { run: 30_000 },
  ...Array.from({ length: 30 }, () => [{ run: 2000 }, { expectState: 'level', range: between(0.15, 0.85) }] as PlcStep[]).flat(),
  { expectState: 'overflow', range: between(0, 0) },
  { expectOutput: 2, on: false },
];

const tanque: PracticeProject = {
  id: 'llenado-tanque-plc',
  level: 'avanzado',
  title: 'Llenado de tanque en PLC con niveles alto y bajo',
  summary: 'Dos sensores de nivel controlan la bomba: el depósito nunca se vacía ni se desborda.',
  concepts: ['PLC', 'Sensores de nivel', 'Control todo/nada', 'Alarma con temporizador'],
  explanation: [
    'El depósito tiene dos **sensores de nivel**: uno al 20 % y otro al 80 %. La bomba arranca cuando el agua baja del nivel bajo y se para al tocar el alto.',
    'Entre los dos sensores la bomba **mantiene su estado** (el `IF` no cambia `bomba`): es la histéresis que evita arranques continuos.',
    'Una **alarma** con temporizador (`TON` de 30 s) avisa si la bomba funciona demasiado tiempo sin que suba el agua: bomba averiada o fuga.',
  ],
  steps: ['Pulsa **RUN**, abre el **Consumo** y pulsa **Marcha**.', 'Observa cómo el nivel sube hasta el 80 %, baja con el consumo hasta el 20 % y vuelve a subir.'],
  expected: 'El nivel oscila entre el 20 % y el 80 % sin desbordarse ni vaciarse.',
  variations: [{ text: 'Usa la entrada analógica `%IW0` (nivel en ‰) para regular entre el 40 % y el 60 % sin sensores.' }],
  project: practiceProject('llenado-tanque-plc', 'Llenado de tanque', { kind: 'plc', plc: plcProgram('tank', TANK_ST, TANK_VARS) }),
  checks: [{ kind: 'plc', label: 'El nivel se mantiene entre los dos sensores', steps: TANK_STEPS }],
};

export const AVANZADO: readonly PracticeProject[] = [astable555, opamps, filtros, puenteH, reguladorTriac, arranqueParo, wien, generador, seguidor, ventilador, expendedora, banda, tanque, tableroTrifasico, arranqueMotor];
