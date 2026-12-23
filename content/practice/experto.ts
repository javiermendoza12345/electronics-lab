import { CircuitBuilder, arduinoProgram, withProps, type Check, type PlcStep } from '@elab/academy';
import estacionHex from '@elab/arduino/examples/estacion-meteorologica/estacion-meteorologica.hex?raw';
import estacionIno from '@elab/arduino/examples/estacion-meteorologica/estacion-meteorologica.ino?raw';
import inversorHex from '@elab/arduino/examples/inversor-spwm/inversor-spwm.hex?raw';
import inversorIno from '@elab/arduino/examples/inversor-spwm/inversor-spwm.ino?raw';
import pidHex from '@elab/arduino/examples/control-pid/control-pid.hex?raw';
import pidIno from '@elab/arduino/examples/control-pid/control-pid.ino?raw';
import type { PlcProgram } from '@elab/schema';
import { pulse } from '../tutorials/avanzado/plc-common';
import { radioAm } from '../tutorials/avanzado/11-radio-am';
import { between } from '../tutorials/shared';
import { DOWN, UP, plcProgram, practiceProject } from './helpers';
import { inversorGiro } from './instalaciones';
import { MAQUINAS } from './maquinas';
import type { PracticeProject } from './model';
import { BOTTOM, RIGHT_X, UNO_ID, addUno, lcdBelow, potOnAnalog, rowOf } from './uno-layout';

const REALTIME = { analysis: 'interactive' } as const;
const RUN_STEPS = 'Pulsa **Iniciar simulación** (análisis *Tiempo real*): la placa ejecuta el programa compilado del sketch.';

/** Fuente simétrica de ±12 V con la masa entre las dos pilas. */
function dualSupply(b: CircuitBuilder, x: number, y: number): CircuitBuilder {
  return b
    .add('vp', 'power.dc-voltage', x, y, { voltage: 12 })
    .add('vn', 'power.dc-voltage', x, y + 8, { voltage: 12 })
    .add('gnd', 'power.ground', x + 4, y + 7)
    .wire('vp.-', 'vn.+')
    .wire('vp.-', 'gnd.G', [{ x: x + 4, y: y + 6 }]);
}

// ───────────────────────── Receptor de radio AM ─────────────────────────

const emisora2 = radioAm.exercises.find((e) => e.id === 'emisora-2');

const radio: PracticeProject = {
  id: 'receptor-radio-am',
  level: 'experto',
  title: 'Receptor de radio AM',
  summary: 'Sintonía LC, detector de germanio y amplificador: escucha dos emisoras girando el condensador variable.',
  concepts: ['Resonancia LC', 'Modulación de amplitud', 'Detector de envolvente', 'Emisor común'],
  explanation: [
    'La antena recibe a la vez dos emisoras de AM: 1 MHz con un tono de 1 kHz y 1,5 MHz con uno de 3 kHz. La **bobina** de 100 µH y el **condensador variable** forman un circuito resonante que solo deja pasar una: `f = 1 / (2π·√(L·C))`.',
    'El **diodo de germanio** (1N34A) se queda con los semiciclos positivos de la portadora y el filtro RC que le sigue conserva solo la envolvente: el audio.',
    'El potenciómetro RV1 es el **volumen** y el transistor 2N3904, en emisor común, amplifica el audio para el auricular.',
    'Es el mismo receptor del tutorial **Radio de AM** de la Academia: allí está explicado paso a paso.',
  ],
  steps: ['El análisis está en **Transitorio** (4 ms con un paso de 25 ns).', 'Simula y mira la lectura del auricular (AUR1): un tono de 1 kHz.', 'Gira el mando de CV1 al 29 %: suena la emisora 2, de 3 kHz.'],
  expected: 'Con CV1 al 68,5 % el auricular recibe el tono de **1 kHz** de la emisora 1; al 29 %, el de **3 kHz** de la emisora 2.',
  variations: [
    emisora2
      ? { text: 'Sintoniza la emisora 2: CV1 al 29 % (unos 113 pF, 1,5 MHz).', apply: emisora2.solve, checks: emisora2.checks }
      : { text: 'Sintoniza la emisora 2: CV1 al 29 % (unos 113 pF, 1,5 MHz).' },
    { text: 'Baja el volumen (RV1) al 30 %: el tono del auricular baja a menos de la mitad.' },
  ],
  project: { ...radioAm.project, id: 'prac-receptor-radio-am', name: 'Práctica: Receptor de radio AM' },
  checks: radioAm.checks,
};

// ───────────────────────── Amplificador clase AB ─────────────────────────

const amplificadorAb: PracticeProject = {
  id: 'amplificador-clase-ab',
  level: 'experto',
  title: 'Amplificador de potencia clase AB (push-pull)',
  summary: 'Dos transistores complementarios se reparten la onda: el NPN empuja los semiciclos positivos y el PNP los negativos.',
  concepts: ['Push-pull', 'Clase AB', 'Distorsión de cruce', 'Seguidor de emisor'],
  explanation: [
    'Q1 (NPN) y Q2 (PNP) son **seguidores de emisor**: la salida copia la tensión de la base menos unos 0,65 V. No dan ganancia de tensión, sino de **corriente**: pueden mover un altavoz de pocos ohmios.',
    'Cada transistor conduce en un semiciclo: Q1 en el positivo y Q2 en el negativo. Por eso se llama **push-pull** (empujar y tirar).',
    'Sin polarización (clase B), los dos están cortados mientras la señal está entre −0,65 y +0,65 V: la salida se queda plana cerca de cero. Es la **distorsión de cruce**.',
    'Los diodos D1 y D2 mantienen cada base 0,65 V por encima o por debajo de la entrada: los transistores están siempre a punto de conducir (**clase AB**) y la salida sigue a la entrada sin escalón.',
  ],
  steps: ['El análisis está en **Transitorio** (5 ms).', 'Compara la entrada (5 V de pico, 1 kHz) con la tensión en la carga RL (VM1).'],
  expected: 'La salida es una senoide de 1 kHz casi igual que la entrada: unos **4,5 V de pico** sobre 100 Ω, sin escalón al pasar por cero.',
  variations: [
    { text: 'Quita los diodos uniendo las bases de Q1 y Q2 directamente con la entrada: verás la distorsión de cruce cerca de 0 V.' },
    { text: 'Baja RL a 47 Ω: los transistores dan más corriente y el pico baja un poco.' },
  ],
  project: practiceProject('amplificador-clase-ab', 'Amplificador clase AB', {
    kind: 'analog',
    circuit: dualSupply(new CircuitBuilder(), -20, 4)
      .add('vin', 'power.ac-voltage', 0, 6, { amplitude: 5, frequency: 1000 }, { ref: 'V1' })
      .add('gnd2', 'power.ground', 0, 14)
      .add('r1', 'passive.resistor', 10, -10, { resistance: 4700 }, DOWN)
      .add('d1', 'semiconductor.diode', 10, -4, { model: '1N4148' }, DOWN)
      .add('d2', 'semiconductor.diode', 10, 2, { model: '1N4148' }, DOWN)
      .add('r2', 'passive.resistor', 10, 8, { resistance: 4700 }, DOWN)
      .add('q1', 'semiconductor.npn', 14, -4, { model: '2N3904' })
      .add('q2', 'semiconductor.pnp', 14, 8, { model: '2N3906' })
      .add('rl', 'passive.resistor', 24, 2, { resistance: 100 }, { ...DOWN, ref: 'RL' })
      .add('vm1', 'instrument.voltmeter', 30, 2, {}, DOWN)
      .add('gnd3', 'power.ground', 24, 11)
      .wire('vin.-', 'gnd2.G')
      .wire('vin.+', 'd1.K', [{ x: 0, y: 2 }])
      .chain('r1.2', 'd1.A')
      .chain('d1.K', 'd2.A')
      .chain('d2.K', 'r2.1')
      .wire('d1.A', 'q1.B')
      .wire('d2.K', 'q2.B')
      .wire('q1.E', 'q2.E')
      .wire('q1.E', 'rl.1', [{ x: 18, y: 2 }])
      .chain('rl.1', 'vm1.+')
      .wire('rl.2', 'gnd3.G', [{ x: 24, y: 11 }])
      .wire('vm1.-', 'gnd3.G', [{ x: 30, y: 11 }])
      .wire('r1.1', 'vp.+', [{ x: 10, y: -14 }, { x: -20, y: -14 }])
      .wire('q1.C', 'r1.1', [{ x: 18, y: -14 }, { x: 10, y: -14 }])
      .wire('r2.2', 'vn.-', [{ x: 10, y: 20 }, { x: -20, y: 20 }])
      .wire('q2.C', 'r2.2', [{ x: 18, y: 20 }, { x: 10, y: 20 }])
      .build(),
    simulation: { analysis: 'tran', tran: { step: 5e-6, stop: 0.005 } },
  }),
  checks: [
    { kind: 'reading', label: 'Pico positivo de unos 4,5 V', component: 'vm1', at: 0.00225, range: between(4, 5.1) },
    { kind: 'reading', label: 'Pico negativo de unos −4,5 V', component: 'vm1', at: 0.00275, range: between(-5.1, -4) },
    { kind: 'reading', label: 'Sin escalón: a 0,1 ms de cruzar por cero ya sigue a la entrada', component: 'vm1', at: 0.0021, range: between(2, 3.5) },
  ],
};

// ───────────────────────── Fuente conmutada reductora (buck) ─────────────────────────

const DUTY = 4700 / (1000 + 2 * 4700);

const buck: PracticeProject = {
  id: 'fuente-conmutada-buck',
  level: 'experto',
  title: 'Fuente conmutada reductora (buck) con 555',
  summary: 'Un MOSFET que se abre y cierra 14 000 veces por segundo, una bobina y un condensador bajan 12 V a unos 5 V sin calentarse.',
  concepts: ['Fuente conmutada', 'Ciclo de trabajo', 'Bobina', 'Diodo de libre circulación'],
  explanation: [
    'Un regulador lineal (como el 7805) baja la tensión quemando la diferencia en calor. Una **fuente conmutada** conecta y desconecta la entrada muy deprisa: en teoría no pierde nada.',
    `El 555 genera una onda cuadrada de unos 14 kHz. Mientras su salida está a 0, el MOSFET P (Q1) conduce y la entrada carga la bobina; el resto del tiempo está abierto. Q1 conduce un **${Math.round(DUTY * 100)} %** del tiempo.`,
    'Cuando Q1 se abre, la bobina se opone a que su corriente cambie: la sigue empujando a la carga a través del **diodo** D1, que cierra el circuito.',
    `L1 y C2 filtran la onda: la salida es la media, \`Vout ≈ ciclo · Vin ≈ ${(DUTY * 12).toFixed(1).replace('.', ',')} V\`, algo menos por las caídas en Q1 y D1. Una fuente real mide la salida y corrige el ciclo de trabajo; aquí es fijo.`,
  ],
  steps: ['El análisis está en **Transitorio** (20 ms con un paso de 1 µs).', 'Simula: la salida sube con alguna oscilación y se estabiliza en unos 5 V.'],
  expected: 'Tras unos milisegundos, la carga de 100 Ω recibe unos **4,9 V** con un rizado de pocos milivoltios.',
  variations: [
    { text: 'Cambia R2 (RB) a 10 kΩ: Q1 conduce más tiempo y la salida sube.' },
    { text: 'Quita C2: la salida tiene un rizado enorme.' },
  ],
  project: practiceProject('fuente-conmutada-buck', 'Fuente buck', {
    kind: 'analog',
    circuit: new CircuitBuilder()
      .add('v1', 'power.dc-voltage', 0, 0, { voltage: 12 })
      .add('u1', 'semiconductor.timer-555', 12, 2)
      .add('r1', 'passive.resistor', 26, -10, { resistance: 1000 }, { ...DOWN, ref: 'RA' })
      .add('r2', 'passive.resistor', 26, -2, { resistance: 4700 }, { ...DOWN, ref: 'RB' })
      .add('c1', 'passive.capacitor', 6, 12, { capacitance: 10e-9 }, DOWN)
      .add('q1', 'semiconductor.pmos', 32, 4, { model: 'BS250' })
      .add('l1', 'passive.inductor', 40, 10, { inductance: 10e-3 })
      .add('d1', 'semiconductor.diode', 38, 20, { model: '1N4148' }, UP)
      .add('c2', 'passive.capacitor-electrolytic', 50, 10, { capacitance: 10e-6 }, DOWN)
      .add('rl', 'passive.resistor', 56, 10, { resistance: 100 }, { ...DOWN, ref: 'RL' })
      .add('vm1', 'instrument.voltmeter', 62, 10, {}, DOWN)
      .add('gnd', 'power.ground', 0, 22)
      .wire('v1.+', 'r1.1', [{ x: 0, y: -10 }])
      .wire('u1.VCC', 'r1.1', [{ x: 20, y: -10 }])
      .wire('u1.RST', 'u1.VCC', [{ x: 10, y: 8 }, { x: 10, y: -8 }, { x: 20, y: -8 }])
      .chain('r1.2', 'r2.1')
      .wire('u1.DIS', 'r1.2', [{ x: 22, y: 6 }, { x: 22, y: -4 }, { x: 26, y: -4 }])
      .wire('r2.2', 'c1.1', [{ x: 26, y: 10 }, { x: 6, y: 10 }])
      .wire('c1.1', 'u1.THR', [{ x: 6, y: 4 }])
      .chain('u1.THR', 'u1.TRIG')
      .wire('u1.OUT', 'q1.G')
      .wire('q1.S', 'r1.1', [{ x: 36, y: -10 }])
      .wire('q1.D', 'l1.1', [{ x: 36, y: 10 }])
      .wire('d1.K', 'l1.1', [{ x: 38, y: 10 }])
      .chain('l1.2', 'c2.+', 'rl.1', 'vm1.+')
      .chain('vm1.-', 'rl.2', 'c2.-')
      .wire('c2.-', 'd1.A', [{ x: 50, y: 20 }])
      .wire('d1.A', 'u1.GND', [{ x: 20, y: 20 }])
      .wire('u1.GND', 'c1.2', [{ x: 20, y: 20 }, { x: 6, y: 20 }])
      .wire('c1.2', 'v1.-', [{ x: 0, y: 20 }])
      .wire('v1.-', 'gnd.G')
      .build(),
    simulation: { analysis: 'tran', tran: { step: 1e-6, stop: 0.02 } },
  }),
  engine: 'ngspice',
  checks: [
    { kind: 'reading', label: 'Salida de unos 5 V', component: 'vm1', at: 0.016, range: between(4.5, 5.4) },
    { kind: 'reading', label: 'Sigue estable al final', component: 'vm1', at: 0.0195, range: between(4.5, 5.4) },
  ],
};

// ───────────────────────── Semáforo de cruce con petición de paso (PLC) ─────────────────────────

const CROSSING_VARS: PlcProgram['variables'] = [
  { name: 'marcha', type: 'BOOL', address: '%IX0.0', comment: 'Interruptor de marcha' },
  { name: 'pulsador', type: 'BOOL', address: '%IX0.1', comment: 'Pulsador de peatones' },
  { name: 'rojo', type: 'BOOL', address: '%QX0.0' },
  { name: 'ambar', type: 'BOOL', address: '%QX0.1' },
  { name: 'verde', type: 'BOOL', address: '%QX0.2' },
  { name: 'peaton_rojo', type: 'BOOL', address: '%QX0.3' },
  { name: 'peaton_verde', type: 'BOOL', address: '%QX0.4' },
];

const CROSSING_ST = `PROGRAM cruce
VAR
  marcha AT %IX0.0 : BOOL; (* Interruptor de marcha *)
  pulsador AT %IX0.1 : BOOL; (* Pulsador de peatones *)
  rojo AT %QX0.0 : BOOL;
  ambar AT %QX0.1 : BOOL;
  verde AT %QX0.2 : BOOL;
  peaton_rojo AT %QX0.3 : BOOL;
  peaton_verde AT %QX0.4 : BOOL;
  estado : INT; (* 0 verde, 1 ámbar, 2 paso de peatones, 3 despeje *)
  peticion : BOOL; (* Alguien ha pulsado y espera *)
  cambio : BOOL; (* Reinicia el temporizador al cambiar de estado *)
  tiempo : TIME;
  T_fase : TON;
END_VAR

IF NOT marcha THEN
  estado := 0;
  peticion := FALSE;
END_IF;

(* La petición se recuerda aunque el pulsador se suelte. *)
IF pulsador AND marcha THEN
  peticion := TRUE;
END_IF;

T_fase(IN := marcha AND NOT cambio, PT := tiempo);
cambio := FALSE;

CASE estado OF
  0: (* Verde para los coches: como mínimo 8 s, y solo cambia si hay petición *)
    tiempo := T#8s;
    IF T_fase.Q AND peticion THEN estado := 1; cambio := TRUE; END_IF;
  1: (* Ámbar 3 s *)
    tiempo := T#3s;
    IF T_fase.Q THEN estado := 2; cambio := TRUE; peticion := FALSE; END_IF;
  2: (* Verde para los peatones 6 s *)
    tiempo := T#6s;
    IF T_fase.Q THEN estado := 3; cambio := TRUE; END_IF;
  3: (* Despeje: todo en rojo 2 s *)
    tiempo := T#2s;
    IF T_fase.Q THEN estado := 0; cambio := TRUE; END_IF;
END_CASE;

verde := marcha AND estado = 0;
ambar := marcha AND estado = 1;
rojo := NOT marcha OR estado >= 2;
peaton_verde := marcha AND estado = 2;
peaton_rojo := NOT peaton_verde;
END_PROGRAM
`;

const CROSSING_STEPS: PlcStep[] = [
  { operate: 0, on: true },
  { run: 20_000 },
  { expectOutput: 2, on: true },
  { expectOutput: 4, on: false },
  ...pulse(1),
  { expectOutput: 1, on: true },
  { expectOutput: 2, on: false },
  { run: 3000 },
  { expectOutput: 4, on: true },
  { expectOutput: 0, on: true },
  { run: 6000 },
  { expectOutput: 4, on: false },
  { expectOutput: 0, on: true },
  { run: 2000 },
  { expectOutput: 2, on: true },
  { expectState: 'conflicts', range: between(0, 0) },
];

const MIN_GREEN_STEPS: PlcStep[] = [
  { operate: 0, on: true },
  { run: 1000 },
  ...pulse(1),
  { run: 4000 },
  { expectOutput: 2, on: true },
  { run: 3500 },
  { expectOutput: 1, on: true },
  { expectState: 'conflicts', range: between(0, 0) },
];

const cruce: PracticeProject = {
  id: 'semaforo-cruce-plc',
  level: 'experto',
  title: 'Semáforo de cruce con pulsador de peatones (PLC)',
  summary: 'Una máquina de estados en texto estructurado: los coches tienen verde hasta que un peatón pulsa, con verde mínimo y despeje.',
  concepts: ['Máquina de estados', 'CASE', 'Temporizadores', 'Seguridad'],
  explanation: [
    'El programa tiene cuatro **estados**: verde para coches, ámbar, verde para peatones y despeje (todo en rojo). La variable `estado` dice en cuál está y un `CASE` decide qué hacer en cada uno.',
    'Un solo temporizador `T_fase` mide el tiempo del estado actual: al cambiar de estado se reinicia (`cambio`) y se le da el tiempo del nuevo.',
    'El pulsador guarda una **petición**: el verde de coches dura **como mínimo 8 s** aunque se pulse antes, y si nadie pulsa, sigue en verde.',
    'Las salidas dependen solo del estado, así que nunca puede haber verde para coches y peatones a la vez. El proceso cuenta esos **conflictos**: deben ser 0.',
  ],
  steps: ['Pulsa **RUN** y activa **Marcha**.', 'Espera: el semáforo sigue en verde.', 'Pulsa el botón de peatones: ámbar 3 s, verde para peatones 6 s, despeje 2 s y vuelta al verde.'],
  expected: 'Sin peatones, verde para siempre; al pulsar, ámbar, paso de peatones y despeje. Nunca dos verdes a la vez.',
  variations: [
    { text: 'Haz que el ámbar parpadee con el semáforo apagado (marcha desactivada), como de noche.' },
    { text: 'Añade un cuarto estado de verde peatonal intermitente al final del paso.' },
  ],
  code: { language: 'st', text: CROSSING_ST },
  project: practiceProject('semaforo-cruce-plc', 'Semáforo de cruce', { kind: 'plc', plc: plcProgram('traffic-light', CROSSING_ST, CROSSING_VARS) }),
  checks: [
    { kind: 'plc', label: 'Ciclo completo al pulsar', steps: CROSSING_STEPS },
    { kind: 'plc', label: 'El verde de coches dura al menos 8 s', steps: MIN_GREEN_STEPS },
  ],
};

// ───────────────────────── Estación meteorológica ─────────────────────────

function estacionCircuit() {
  const lcdX = 30;
  const lcdY = 44;
  const b = addUno(new CircuitBuilder())
    .add('ldr1', 'sensor.ldr', BOTTOM.v5, 38, { lux: 300 }, DOWN)
    .add('r1', 'passive.resistor', BOTTOM.a0, 46, { resistance: 10_000 }, DOWN)
    .wire('ldr1.1', `${UNO_ID}.5V`)
    .wire('ldr1.2', 'r1.1', [{ x: BOTTOM.v5, y: 46 }])
    .wire('r1.1', `${UNO_ID}.A0`)
    .wire('r1.2', `${UNO_ID}.GND2`, [{ x: BOTTOM.a0, y: 54 }, { x: -6, y: 54 }, { x: -6, y: 16 }, { x: 0, y: 16 }])
    .add('dht1', 'sensor.dht11', RIGHT_X + 10, 8, { temperature: 22, humidity: 50 }, { flipped: true })
    .wire('dht1.DATA', `${UNO_ID}.D2`, [{ x: RIGHT_X + 8, y: 16 }, { x: 24, y: 16 }])
    .wire('dht1.GND', `${UNO_ID}.GND2`, [{ x: RIGHT_X + 4, y: 14 }, { x: RIGHT_X + 4, y: 4 }, { x: 0, y: 4 }]);
  // El DHT11 toma los 5 V de la misma línea que alimenta la LCD.
  return lcdBelow(b, lcdX, lcdY)
    .wire('dht1.VCC', 'lcd1.VCC', [{ x: RIGHT_X + 12, y: 14 }, { x: RIGHT_X + 12, y: BOTTOM.y + 3 }, { x: lcdX - 4, y: BOTTOM.y + 3 }, { x: lcdX - 4, y: lcdY + 2 }])
    .build();
}

const estacion: PracticeProject = {
  id: 'estacion-meteorologica',
  level: 'experto',
  title: 'Estación meteorológica con DHT11, LDR y LCD',
  summary: 'Temperatura, humedad y luz en una pantalla LCD y por el puerto serie, con avisos de calor y de noche.',
  concepts: ['Varios sensores', 'Protocolo de un hilo', 'I2C', 'Formato de texto'],
  explanation: [
    'El **DHT11** envía temperatura y humedad en 40 bits por un solo cable: el programa mide la duración de cada pulso para distinguir ceros (26 µs) de unos (70 µs).',
    'La **LDR** forma un divisor con una resistencia de 10 kΩ: con más luz baja su resistencia y sube la tensión de A0. El programa la convierte a un porcentaje.',
    'La **LCD 16x2** se maneja por I2C (dos cables). `snprintf` arma cada línea con un ancho fijo para que no queden restos del texto anterior.',
    'Cada 2 s se repite la lectura. Por encima de 30 °C la pantalla avisa de **CALOR** y con poca luz, de **NOCHE**.',
  ],
  steps: [RUN_STEPS, 'Mira la LCD y el monitor serie.', 'Cambia la temperatura del DHT11 a 32 °C y la luz de la LDR a 1 lx.'],
  expected: 'La pantalla muestra `T:22C  H:50%` y la luz en %; a 32 °C avisa de CALOR y con 1 lx la luz baja casi a 0 %.',
  variations: [{ text: 'Guarda la temperatura máxima y mínima y muéstralas al pulsar un botón.' }, { text: 'Calcula el índice de calor (sensación térmica) con la temperatura y la humedad.' }],
  code: { language: 'arduino-cpp', text: estacionIno },
  project: practiceProject('estacion-meteorologica', 'Estación meteorológica', { kind: 'arduino', circuit: estacionCircuit(), simulation: REALTIME, code: [arduinoProgram(UNO_ID, 'Estación', estacionIno, estacionHex)] }),
  checks: [
    {
      kind: 'arduino',
      label: 'Temperatura, humedad y luz',
      steps: [{ run: 1.5 }, { expectSerial: 'Temperatura: 22 C  Humedad: 50 %' }, { expectSerialValue: between(20, 100) }],
    },
    {
      kind: 'arduino',
      label: 'Calor y oscuridad',
      steps: [{ sensor: 'dht1:t', value: 32 }, { sensor: 'ldr1', value: 1 }, { run: 1.5 }, { expectSerial: 'Temperatura: 32 C' }, { expectSerialValue: between(0, 10) }],
    },
  ],
};

// ───────────────────────── Control PID ─────────────────────────

function pidCircuit() {
  const x = RIGHT_X;
  const b = addUno(new CircuitBuilder())
    .add('c1', 'passive.capacitor-electrolytic', x, 48, { capacitance: 100e-6 }, UP)
    .add('r2', 'passive.resistor', x + 6, 42, { resistance: 47_000 }, { ...DOWN, ref: 'R2' })
    .add('r1', 'passive.resistor', x + 10, 48, { resistance: 10_000 }, { ref: 'R1' })
    .wire('c1.-', `${UNO_ID}.GND`, [{ x, y: 40 }, { x: BOTTOM.gnd, y: 40 }])
    .wire('r2.1', 'c1.-', [{ x: x + 6, y: 40 }, { x, y: 40 }])
    .wire('c1.+', 'r2.2')
    .wire('r2.2', 'r1.1')
    .wire('c1.+', `${UNO_ID}.A0`, [{ x: x - 3, y: 48 }, { x: x - 3, y: 37 }, { x: BOTTOM.a0, y: 37 }])
    .wire('r1.2', `${UNO_ID}.D9`, [{ x: x + 20, y: 48 }, { x: x + 20, y: 10 }, { x: 10, y: 10 }]);
  return potOnAnalog(b, 'rv1', 2, { position: 50 }).build();
}

const pid: PracticeProject = {
  id: 'control-pid',
  level: 'experto',
  title: 'Control PID de temperatura con Arduino',
  summary: 'Un lazo de control cerrado: el Arduino mide, compara con la consigna y ajusta la potencia para llegar sin pasarse.',
  concepts: ['Lazo cerrado', 'PID', 'Anti-windup', 'PWM'],
  explanation: [
    'La «planta» es un horno simulado con un circuito RC: el PWM del pin 9 lo calienta a través de R1, C1 guarda el calor y R2 lo deja escapar. A0 lee la temperatura (0 a 5 V = 0 a 100 °C) y el potenciómetro de A2 fija la **consigna**.',
    'Cada 50 ms el programa calcula `potencia = KP·error + KI·∫error − KD·d(temperatura)/dt`. La parte **P** reacciona al error actual, la **I** elimina el error que queda a la larga y la **D** frena cuando la temperatura sube deprisa.',
    'Con solo P, la temperatura se quedaría por debajo de la consigna (hace falta potencia para compensar la fuga). La integral la lleva exactamente a la consigna.',
    '**Anti-windup**: si la salida está saturada (0 o 255) no se integra; si no, la integral crecería sin límite y la temperatura se pasaría mucho.',
  ],
  steps: [RUN_STEPS, 'Abre el monitor serie: verás la consigna, la potencia y la temperatura cada 250 ms.', 'Mueve el potenciómetro y observa cómo la temperatura sigue a la consigna.'],
  expected: 'Con la consigna en 50 °C la temperatura llega a **50 °C** en unos segundos y se queda ahí; al bajar la consigna a 30 °C, baja a 30 °C.',
  variations: [{ text: 'Pon KI = 0: la temperatura se queda por debajo de la consigna (error permanente).' }, { text: 'Multiplica KP por 5: llega antes pero oscila.' }],
  code: { language: 'arduino-cpp', text: pidIno },
  project: practiceProject('control-pid', 'Control PID', { kind: 'arduino', circuit: pidCircuit(), simulation: REALTIME, code: [arduinoProgram(UNO_ID, 'PID', pidIno, pidHex)] }),
  checks: [
    { kind: 'arduino', label: 'Llega a la consigna de 50 °C', steps: [{ run: 6 }, { expectSerialValue: between(47, 53) }] },
    { kind: 'arduino', label: 'Sigue una consigna nueva de 30 °C', steps: [{ run: 4 }, { pot: 'rv1', position: 0.3 }, { run: 6 }, { expectSerialValue: between(27, 33) }] },
  ],
};

// ───────────────────────── Inversor SPWM ─────────────────────────

function inversorCircuit() {
  const row = rowOf(9, [9, 10]) - 6;
  const x = RIGHT_X + 6;
  const w = 30;
  return addUno(new CircuitBuilder())
    .add('vb', 'power.dc-voltage', x + w + 12, row - 10, { voltage: 5 }, { ref: 'VBUS' })
    .add('q1', 'semiconductor.pmos', x, row - 6, { model: 'BS250' })
    .add('q2', 'semiconductor.nmos', x, row + 4, { model: '2N7000' })
    .add('q3', 'semiconductor.pmos', x + w, row - 6, { model: 'BS250' }, { flipped: true })
    .add('q4', 'semiconductor.nmos', x + w, row + 4, { model: '2N7000' }, { flipped: true })
    .add('l1', 'passive.inductor', x + 6, row - 1, { inductance: 1e-3 })
    .add('c1', 'passive.capacitor', x + 16, row - 5, { capacitance: 100e-6 })
    .add('rl', 'passive.resistor', x + 16, row - 1, { resistance: 47 }, { ref: 'RL' })
    .add('vm1', 'instrument.voltmeter', x + 16, row + 3, {})
    .wire('q1.D', 'q2.D')
    .wire('q3.D', 'q4.D')
    .wire('l1.1', 'q1.D', [{ x: x + 4, y: row - 1 }])
    .wire('l1.2', 'rl.1', [{ x: x + 14, y: row - 1 }])
    .wire('c1.1', 'rl.1', [{ x: x + 14, y: row - 5 }, { x: x + 14, y: row - 1 }])
    .wire('vm1.+', 'rl.1', [{ x: x + 14, y: row + 3 }, { x: x + 14, y: row - 1 }])
    .wire('rl.2', 'q3.D', [{ x: x + w - 4, y: row - 1 }])
    .wire('c1.2', 'rl.2', [{ x: x + 24, y: row - 5 }, { x: x + 24, y: row - 1 }])
    .wire('vm1.-', 'rl.2', [{ x: x + 24, y: row + 3 }, { x: x + 24, y: row - 1 }])
    .wire('q1.G', 'q2.G')
    .wire('q3.G', 'q4.G')
    .wire('q1.G', `${UNO_ID}.D9`, [{ x: x - 2, y: row - 6 }, { x: x - 2, y: row + 10 }, { x: 10, y: row + 10 }])
    .wire('q3.G', `${UNO_ID}.D10`, [{ x: x + w + 2, y: row - 6 }, { x: x + w + 2, y: row + 12 }, { x: 8, y: row + 12 }])
    .wire('q1.S', 'q3.S', [{ x: x + 4, y: row - 12 }, { x: x + w - 4, y: row - 12 }])
    .wire('vb.+', 'q3.S', [{ x: x + w + 12, y: row - 12 }, { x: x + w - 4, y: row - 12 }])
    .wire('q2.S', 'q4.S', [{ x: x + 4, y: row + 10 }, { x: x + w - 4, y: row + 10 }])
    .wire('vb.-', 'q4.S', [{ x: x + w + 12, y: row + 10 }, { x: x + w - 4, y: row + 10 }])
    .wire('vb.-', `${UNO_ID}.GND`, [{ x: x + w + 12, y: 40 }, { x: BOTTOM.gnd, y: 40 }])
    .build();
}

const inversor: PracticeProject = {
  id: 'inversor-spwm',
  level: 'experto',
  title: 'Inversor de continua a alterna con PWM senoidal',
  summary: 'El Arduino genera PWM senoidal (SPWM) para un puente H; un filtro LC deja en la carga una alterna de 50 Hz.',
  concepts: ['Inversor', 'SPWM', 'Puente H', 'Filtro LC', 'Timer1'],
  explanation: [
    'Un inversor convierte continua (una batería) en alterna. Aquí el puente H de MOSFET conecta la carga en un sentido o en el otro unas 3900 veces por segundo.',
    'El **Timer1** genera el PWM por hardware: el pin 9 da el PWM y el pin 10 el **complementario**. En cada periodo, una interrupción toma el siguiente valor de una tabla con un seno: el ciclo de trabajo varía **senoidalmente** 50 veces por segundo.',
    'La tensión media en la carga sigue a ese seno. El **filtro LC** (1 mH y 100 µF, corte a unos 500 Hz) deja pasar los 50 Hz y quita la portadora de 3,9 kHz.',
    'Los inversores de los paneles solares y los SAI hacen lo mismo con un transformador para subir la tensión.',
  ],
  steps: [RUN_STEPS, 'Mira la lectura de VM1 (tensión en la carga): sube y baja 50 veces por segundo.'],
  expected: 'En la carga de 47 Ω aparece una alterna senoidal de **50 Hz** de unos **2 V de pico** (los MOSFET pequeños pierden parte de los 5 V).',
  variations: [{ text: 'Cambia `MUESTRAS` a 65: la frecuencia sube a 60 Hz, la de la red de América.' }, { text: 'Quita C1: en la carga queda mucha portadora de 3,9 kHz.' }],
  code: { language: 'arduino-cpp', text: inversorIno },
  project: practiceProject('inversor-spwm', 'Inversor SPWM', { kind: 'arduino', circuit: inversorCircuit(), simulation: REALTIME, code: [arduinoProgram(UNO_ID, 'Inversor', inversorIno, inversorHex)] }),
  // Medias de VM1 en 5 ms alrededor de un pico positivo y del negativo siguiente (50 Hz).
  checks: [
    {
      kind: 'arduino',
      label: 'Alterna de 50 Hz en la carga',
      steps: [
        { run: 0.1075 },
        { expectSerial: 'Inversor en marcha: 50 Hz' },
        { run: 0.005 },
        { expectReading: 'vm1', range: between(1.2, 2.8) },
        { run: 0.005 },
        { run: 0.005 },
        { expectReading: 'vm1', range: between(-2.8, -1.2) },
      ],
    },
  ],
};

// ───────────────────────── Ecualizador de 3 bandas ─────────────────────────

interface EqBand {
  readonly n: number;
  readonly y: number;
  /** Entrada: resistencia y, si la banda corta los graves, un condensador en serie. */
  readonly input: { readonly r: number; readonly c?: number };
  /** Realimentación: resistencia y, si la banda corta los agudos, un condensador en paralelo. */
  readonly feedback: { readonly r: number; readonly c?: number };
}

/** Etapa inversora de una banda: entrada en (−8, y − 1), salida del operacional en (17, y). */
function band(b: CircuitBuilder, { n, y, input, feedback }: EqBand): CircuitBuilder {
  const u = `u${n}`;
  b.add(u, 'analog.opamp', 10, y);
  b.add(`ri${n}`, 'passive.resistor', 0, y - 1, { resistance: input.r });
  if (input.c !== undefined) {
    b.add(`ci${n}`, 'passive.capacitor', -8, y - 1, { capacitance: input.c });
    b.wire(`ci${n}.2`, `ri${n}.1`);
  }
  b.wire(`ri${n}.2`, `${u}.IN-`, [{ x: 8, y: y - 1 }]);
  b.add(`rf${n}`, 'passive.resistor', 10, y - 7, { resistance: feedback.r });
  b.wire(`rf${n}.1`, `${u}.IN-`, [{ x: 8, y: y - 7 }, { x: 8, y: y - 1 }]);
  b.wire(`rf${n}.2`, `${u}.OUT`, [{ x: 19, y: y - 7 }, { x: 19, y }]);
  if (feedback.c !== undefined) {
    b.add(`cf${n}`, 'passive.capacitor', 10, y - 10, { capacitance: feedback.c });
    b.wire(`cf${n}.1`, `rf${n}.1`, [{ x: 8, y: y - 10 }, { x: 8, y: y - 7 }]);
    b.wire(`cf${n}.2`, `rf${n}.2`, [{ x: 19, y: y - 10 }, { x: 19, y: y - 7 }]);
  }
  b.wire(`${u}.IN+`, 'gnd.G', [{ x: 8, y: y + 1 }, { x: 8, y: y + 5 }, { x: -26, y: y + 5 }]);
  b.wire(`${u}.V+`, 'vp.+', [{ x: 13, y: y - 13 }, { x: -30, y: y - 13 }]);
  b.wire(`${u}.V-`, 'vn.-', [{ x: 13, y: y + 7 }, { x: -32, y: y + 7 }]);
  // Mando de la banda: el cursor lleva la señal al mezclador.
  b.add(`rv${n}`, 'passive.potentiometer', 22, y + 3, { resistance: 10_000, position: 100 }, { rotation: 270 });
  b.wire(`rv${n}.2`, `${u}.OUT`, [{ x: 22, y }]);
  b.wire(`rv${n}.1`, 'gnd.G', [{ x: 22, y: y + 5 }, { x: -26, y: y + 5 }]);
  b.add(`rm${n}`, 'passive.resistor', 28, y + 2, { resistance: 10_000 });
  b.wire(`rv${n}.W`, `rm${n}.1`, [{ x: 24, y: y + 1 }, { x: 24, y: y + 2 }]);
  return b.wire(`rm${n}.2`, 'u4.IN-', [{ x: 38, y: y + 2 }, { x: 38, y: 23 }]);
}

function ecualizadorCircuit(): CircuitBuilder {
  const b = new CircuitBuilder()
    .add('vp', 'power.dc-voltage', -30, -20, { voltage: 12 })
    .add('vn', 'power.dc-voltage', -30, -12, { voltage: 12 })
    .add('gnd', 'power.ground', -26, -13)
    .wire('vp.-', 'vn.+')
    .wire('vp.-', 'gnd.G', [{ x: -26, y: -14 }])
    .add('vin', 'power.ac-voltage', -18, 6, { amplitude: 1, frequency: 100 }, { ref: 'V1' })
    .add('gndi', 'power.ground', -18, 14)
    .wire('vin.-', 'gndi.G')
    .add('u4', 'analog.opamp', 40, 24);
  return b;
}

const EQ_BANDS: readonly EqBand[] = [
  { n: 1, y: 0, input: { r: 10_000 }, feedback: { r: 10_000, c: 47e-9 } },
  { n: 2, y: 24, input: { c: 47e-9, r: 10_000 }, feedback: { r: 10_000, c: 4.7e-9 } },
  { n: 3, y: 48, input: { c: 4.7e-9, r: 10_000 }, feedback: { r: 10_000 } },
];

function ecualizador() {
  const b = ecualizadorCircuit();
  for (const eqBand of EQ_BANDS) {
    band(b, eqBand);
    const first = eqBand.input.c === undefined ? `ri${eqBand.n}` : `ci${eqBand.n}`;
    b.wire('vin.+', `${first}.1`, [{ x: -18, y: -1 }, { x: -12, y: -1 }, { x: -12, y: eqBand.y - 1 }]);
  }
  return b
    .add('rf4', 'passive.resistor', 40, 17, { resistance: 10_000 })
    .wire('rf4.1', 'u4.IN-', [{ x: 38, y: 17 }, { x: 38, y: 23 }])
    .wire('rf4.2', 'u4.OUT', [{ x: 49, y: 17 }, { x: 49, y: 24 }])
    .wire('u4.IN+', 'gnd.G', [{ x: 38, y: 25 }, { x: 38, y: 29 }, { x: -26, y: 29 }])
    .wire('u4.V+', 'vp.+', [{ x: 43, y: 11 }, { x: -30, y: 11 }])
    .wire('u4.V-', 'vn.-', [{ x: 43, y: 31 }, { x: -32, y: 31 }])
    .add('vm1', 'instrument.voltmeter', 52, 24, {}, DOWN)
    .chain('u4.OUT', 'vm1.+')
    .wire('vm1.-', 'gnd.G', [{ x: 52, y: 34 }, { x: -26, y: 34 }])
    .build();
}

const eqCheck = (label: string, at: number, min: number, max: number): Check => ({ kind: 'reading', label, component: 'vm1', at, range: between(min, max) });

const eq: PracticeProject = {
  id: 'ecualizador-3-bandas',
  level: 'experto',
  title: 'Ecualizador de audio de 3 bandas',
  summary: 'Tres filtros activos separan graves, medios y agudos; tres mandos regulan cada banda y un mezclador las suma.',
  concepts: ['Filtros activos', 'Pasa-banda', 'Mezclador sumador', 'Audio'],
  explanation: [
    'La señal entra a la vez en tres filtros con operacional: **graves** (pasa-bajos, corte en 340 Hz), **medios** (pasa-banda de 340 Hz a 3,4 kHz) y **agudos** (pasa-altos desde 3,4 kHz).',
    'Cada filtro es un inversor: en graves, C en paralelo con la realimentación quita los agudos; en agudos, C en serie con la entrada quita los graves; en medios están los dos condensadores.',
    'Los potenciómetros RV1 a RV3 son los **mandos** de cada banda. U4 es un **sumador inversor**: su salida es la suma (cambiada de signo) de las tres bandas.',
    'Como cada filtro invierte y el sumador vuelve a invertir, la salida está en fase con la entrada en las frecuencias donde la banda deja pasar la señal.',
  ],
  steps: ['El análisis está en **Transitorio** con una entrada de 100 Hz.', 'Compara la entrada y la salida; luego baja el mando de graves (RV1) a 0 y vuelve a simular.', 'Cambia la frecuencia de V1 a 1 kHz y a 10 kHz y prueba los otros mandos.'],
  expected: 'A 100 Hz la salida es casi igual que la entrada (1 V de pico) y viene casi toda de los graves: con RV1 a 0 casi desaparece.',
  variations: [
    {
      text: 'Baja el mando de graves (RV1) a 0: a 100 Hz la salida casi desaparece.',
      apply: (p) => withProps(p, 'rv1', { position: 0 }),
      checks: [eqCheck('Con los graves a 0, a 100 Hz casi no hay salida', 0.0225, -0.4, 0.4)],
    },
  ],
  project: practiceProject('ecualizador-3-bandas', 'Ecualizador de 3 bandas', {
    kind: 'analog',
    circuit: ecualizador(),
    simulation: { analysis: 'tran', tran: { step: 2e-5, stop: 0.03 } },
  }),
  checks: [eqCheck('A 100 Hz la salida sigue a la entrada (pico de unos 1 V)', 0.0225, 0.7, 1.2), eqCheck('Y su pico negativo', 0.0275, -1.2, -0.7)],
};

// ───────────────────────── ALU de 4 bits ─────────────────────────

/**
 * Bit `i` de la ALU: XOR que invierte B al restar y sumador completo. Cada bloque ocupa 18
 * unidades de alto; el acarreo baja al bloque siguiente.
 */
function aluBit(b: CircuitBuilder, i: number, a: number, bb: number): CircuitBuilder {
  const y = 18 * i;
  const id = (s: string) => `${s}${i}`;
  b.add(id('a'), 'logic.input', -12, y, { value: String(a) }, { ref: `A${i}` })
    .add(id('b'), 'logic.input', -24, y + 4, { value: String(bb) }, { ref: `B${i}` })
    .add(id('xb'), 'logic.xor', -16, y + 4)
    .add(id('x1'), 'logic.xor', 12, y)
    .add(id('a1'), 'logic.and', 12, y + 6)
    .add(id('x2'), 'logic.xor', 24, y + 1)
    .add(id('a2'), 'logic.and', 24, y + 10)
    .add(id('o1'), 'logic.or', 34, y + 7)
    .wire(`${id('b')}.Y`, `${id('xb')}.A`)
    .wire(`m.Y`, `${id('xb')}.B`, [{ x: -28, y: -6 }, { x: -28, y: y + 6 }])
    .wire(`${id('a')}.Y`, `${id('x1')}.A`)
    .wire(`${id('a')}.Y`, `${id('a1')}.A`, [{ x: 8, y }, { x: 8, y: y + 6 }])
    .wire(`${id('xb')}.Y`, `${id('x1')}.B`, [{ x: 10, y: y + 5 }, { x: 10, y: y + 2 }])
    .wire(`${id('xb')}.Y`, `${id('a1')}.B`, [{ x: 10, y: y + 5 }, { x: 10, y: y + 8 }])
    .wire(`${id('x1')}.Y`, `${id('x2')}.A`)
    .wire(`${id('x1')}.Y`, `${id('a2')}.A`, [{ x: 21, y: y + 1 }, { x: 21, y: y + 10 }])
    .wire(`${id('x2')}.B`, `${id('a2')}.B`, [{ x: 22, y: y + 3 }, { x: 22, y: y + 12 }])
    .wire(`${id('a1')}.Y`, `${id('o1')}.A`)
    .wire(`${id('a2')}.Y`, `${id('o1')}.B`, [{ x: 32, y: y + 11 }, { x: 32, y: y + 9 }]);
  // La suma va al visualizador: cada bit por su propia columna para que no se crucen.
  const col = [56, 54, 54, 56][i] ?? 56;
  b.wire(`${id('x2')}.Y`, `dsp.D${i}`, [{ x: col, y: y + 2 }, { x: col, y: 20 + 2 * i }]);
  // Acarreo de entrada: M en el bit 0 (al restar suma el 1 del complemento a 2), el
  // acarreo del bit anterior en los demás.
  if (i === 0) b.wire('m.Y', `${id('x2')}.B`, [{ x: 22, y: -6 }, { x: 22, y: y + 3 }]);
  else b.wire(`o1${i - 1}.Y`, `${id('x2')}.B`, [{ x: 46, y: y - 10 }, { x: 46, y: y - 4 }, { x: 22, y: y - 4 }, { x: 22, y: y + 3 }]);
  return b;
}

function aluCircuit(a: number, bb: number, m: 0 | 1) {
  const b = new CircuitBuilder().add('m', 'logic.input', -36, -6, { value: String(m) }, { ref: 'M' }).add('dsp', 'logic.hex-display', 60, 20, {}, { ref: 'RES' });
  for (let i = 0; i < 4; i++) aluBit(b, i, (a >> i) & 1, (bb >> i) & 1);
  return b.add('pco', 'logic.probe', 44, 62, {}, { ref: 'CO' }).wire('o13.Y', 'pco.A').build();
}

const aluInputs = (a: number, bb: number) => {
  const props: Record<string, { value: string }> = {};
  for (let i = 0; i < 4; i++) {
    props[`a${i}`] = { value: String((a >> i) & 1) };
    props[`b${i}`] = { value: String((bb >> i) & 1) };
  }
  return props;
};

const alu: PracticeProject = {
  id: 'alu-4-bits',
  level: 'experto',
  title: 'ALU de 4 bits: sumador y restador',
  summary: 'Cuatro sumadores completos encadenados y cuatro XOR: la misma red suma o resta números de 4 bits.',
  concepts: ['Sumador de 4 bits', 'Complemento a 2', 'Acarreo', 'Unidad aritmética'],
  explanation: [
    'Cada bloque es un **sumador completo** (el de la práctica intermedia): suma un bit de A, uno de B y el acarreo del bloque anterior. Encadenados, suman dos números de 4 bits (0 a 15).',
    'Para **restar** se usa el **complemento a 2**: `A − B = A + (no B) + 1`. Las cuatro XOR invierten B cuando M = 1, y el mismo M entra como acarreo del bit 0: es el «+1».',
    'El visualizador muestra el resultado en hexadecimal. CO es el acarreo final: al sumar indica que el resultado no cabe en 4 bits; al restar vale 1 si A ≥ B (no hay préstamo).',
    'El corazón de cualquier procesador es una **ALU** como esta, con más bits y más operaciones (AND, OR, desplazamientos…) elegidas con más líneas de modo.',
  ],
  steps: ['Elige el análisis **Digital** y simula: A = 7 (0111) y B = 3 (0011) con M = 0.', 'El visualizador muestra **A** (10 en hexadecimal).', 'Pon M = 1: muestra **4** (7 − 3) y CO = 1.'],
  expected: '7 + 3 = **A** (10), CO = 0; con M = 1, 7 − 3 = **4** y CO = 1.',
  variations: [
    {
      text: 'Pon M = 1 para restar: 7 − 3 = 4 y CO = 1 (no hay préstamo).',
      apply: (p) => withProps(p, 'm', { value: '1' }),
      checks: [
        { kind: 'hex', label: '7 − 3 = 4', component: 'dsp', at: 0.0005, value: 4 },
        { kind: 'logic', label: 'CO = 1: A ≥ B', component: 'pco', at: 0.0005, value: 1 },
      ],
    },
    {
      text: 'Con A = 3 y B = 7, resta: el resultado es C (−4 en complemento a 2) y CO = 0.',
      apply: (p) => {
        let q = withProps(p, 'm', { value: '1' });
        for (const [id, props] of Object.entries(aluInputs(3, 7))) q = withProps(q, id, props);
        return q;
      },
      checks: [
        { kind: 'hex', label: '3 − 7 = −4 = C', component: 'dsp', at: 0.0005, value: 12 },
        { kind: 'logic', label: 'CO = 0: hay préstamo', component: 'pco', at: 0.0005, value: 0 },
      ],
    },
    {
      text: 'Suma 9 + 8: el resultado (17) no cabe en 4 bits; el visualizador muestra 1 y CO = 1.',
      apply: (p) => {
        let q = p;
        for (const [id, props] of Object.entries(aluInputs(9, 8))) q = withProps(q, id, props);
        return q;
      },
      checks: [
        { kind: 'hex', label: '9 + 8 = 1 y se lleva 1', component: 'dsp', at: 0.0005, value: 1 },
        { kind: 'logic', label: 'CO = 1: desbordamiento', component: 'pco', at: 0.0005, value: 1 },
      ],
    },
  ],
  project: practiceProject('alu-4-bits', 'ALU de 4 bits', { kind: 'digital', circuit: aluCircuit(7, 3, 0), simulation: { analysis: 'digital', digital: { stop: 0.001 } } }),
  checks: [
    { kind: 'hex', label: '7 + 3 = A (10)', component: 'dsp', at: 0.0005, value: 10 },
    { kind: 'logic', label: 'CO = 0', component: 'pco', at: 0.0005, value: 0 },
  ],
};

// ───────────────────────── Ascensor de 3 pisos (PLC) ─────────────────────────

const ELEVATOR_VARS: PlcProgram['variables'] = [
  { name: 'llamada0', type: 'BOOL', address: '%IX0.0', comment: 'Botón del piso 0' },
  { name: 'llamada1', type: 'BOOL', address: '%IX0.1', comment: 'Botón del piso 1' },
  { name: 'llamada2', type: 'BOOL', address: '%IX0.2', comment: 'Botón del piso 2' },
  { name: 'piso0', type: 'BOOL', address: '%IX0.3', comment: 'Cabina en el piso 0' },
  { name: 'piso1', type: 'BOOL', address: '%IX0.4', comment: 'Cabina en el piso 1' },
  { name: 'piso2', type: 'BOOL', address: '%IX0.5', comment: 'Cabina en el piso 2' },
  { name: 'subir', type: 'BOOL', address: '%QX0.0' },
  { name: 'bajar', type: 'BOOL', address: '%QX0.1' },
  { name: 'puerta', type: 'BOOL', address: '%QX0.2' },
];

const ELEVATOR_ST = `PROGRAM ascensor
VAR
  llamada0 AT %IX0.0 : BOOL; (* Botón del piso 0 *)
  llamada1 AT %IX0.1 : BOOL; (* Botón del piso 1 *)
  llamada2 AT %IX0.2 : BOOL; (* Botón del piso 2 *)
  piso0 AT %IX0.3 : BOOL; (* Cabina en el piso 0 *)
  piso1 AT %IX0.4 : BOOL; (* Cabina en el piso 1 *)
  piso2 AT %IX0.5 : BOOL; (* Cabina en el piso 2 *)
  subir AT %QX0.0 : BOOL;
  bajar AT %QX0.1 : BOOL;
  puerta AT %QX0.2 : BOOL;
  destino : INT;
  actual : INT;
  en_destino : BOOL;
  abrir : BOOL;
  llegada : R_TRIG;
  T_puerta : TON; (* Tiempo con la puerta abierta *)
  T_cerrada : TON; (* Espera a que la puerta termine de cerrarse *)
END_VAR

(* Piso actual: el último sensor que ha visto la cabina. *)
IF piso0 THEN actual := 0; ELSIF piso1 THEN actual := 1; ELSIF piso2 THEN actual := 2; END_IF;

(* Una llamada fija el destino. *)
IF llamada0 THEN destino := 0; ELSIF llamada1 THEN destino := 1; ELSIF llamada2 THEN destino := 2; END_IF;

en_destino := (destino = 0 AND piso0) OR (destino = 1 AND piso1) OR (destino = 2 AND piso2);

(* Al llegar al destino, la puerta se abre 3 s. *)
llegada(CLK := en_destino);
IF llegada.Q THEN abrir := TRUE; END_IF;
T_puerta(IN := abrir, PT := T#3s);
IF T_puerta.Q THEN abrir := FALSE; END_IF;
puerta := abrir;

(* La cabina solo se mueve con la puerta cerrada del todo (1 s después de la orden). *)
T_cerrada(IN := NOT abrir, PT := T#1s);
subir := T_cerrada.Q AND NOT en_destino AND destino > actual;
bajar := T_cerrada.Q AND NOT en_destino AND destino < actual;
END_PROGRAM
`;

const ELEVATOR_STEPS: PlcStep[] = [
  { run: 100 },
  ...pulse(2),
  { run: 3000 },
  { expectState: 'position', range: between(-0.01, 0.01) },
  { run: 3000 },
  { expectOutput: 0, on: true },
  { expectOutput: 2, on: false },
  { run: 3000 },
  { expectState: 'position', range: between(1.97, 2.03) },
  { expectOutput: 2, on: true },
  { run: 4000 },
  ...pulse(1),
  { run: 3000 },
  { expectState: 'position', range: between(0.97, 1.03) },
  { expectOutput: 2, on: true },
  { expectState: 'faults', range: between(0, 0) },
];

const ascensor: PracticeProject = {
  id: 'ascensor-3-pisos-plc',
  level: 'experto',
  title: 'Ascensor de 3 pisos (PLC)',
  summary: 'Botones de llamada, sensores de piso, motor de subida y bajada y puerta temporizada, sin moverse nunca con la puerta abierta.',
  concepts: ['PLC', 'Variables enteras', 'Flanco R_TRIG', 'Enclavamientos de seguridad'],
  explanation: [
    'El programa guarda dos números: `actual` (el último piso que ha visto un sensor) y `destino` (el último botón pulsado). Si el destino está por encima, sube; si está por debajo, baja.',
    'Al llegar, el flanco `llegada` abre la puerta 3 s. La cabina no arranca hasta 1 s después de cerrar la orden de la puerta: es lo que tarda en cerrarse del todo.',
    '`subir` y `bajar` nunca pueden estar a la vez (el destino no puede ser mayor y menor que el actual), y ninguna se activa con la puerta abierta: son **enclavamientos** de seguridad.',
    'El proceso cuenta los **fallos**: moverse con la puerta abierta, subir y bajar a la vez o chocar contra el final del hueco. Deben ser 0.',
  ],
  steps: ['Pulsa **RUN**: la puerta se abre 3 s en el piso 0.', 'Pulsa la llamada del piso 2: la cabina sube, se detiene y abre la puerta.', 'Prueba con el piso 1 y con el 0.'],
  expected: 'La cabina va al piso pedido a 0,5 pisos por segundo, para en el sensor y abre la puerta 3 s. Nunca se mueve con la puerta abierta.',
  variations: [{ text: 'Recuerda varias llamadas a la vez (una variable por piso) y atiéndelas en el sentido de la marcha, como un ascensor real.' }],
  code: { language: 'st', text: ELEVATOR_ST },
  project: practiceProject('ascensor-3-pisos-plc', 'Ascensor de 3 pisos', { kind: 'plc', plc: plcProgram('elevator', ELEVATOR_ST, ELEVATOR_VARS) }),
  checks: [{ kind: 'plc', label: 'Sube al piso 2 y baja al 1 sin fallos', steps: ELEVATOR_STEPS }],
};

export const EXPERTO: readonly PracticeProject[] = [radio, amplificadorAb, buck, cruce, estacion, pid, inversor, eq, alu, ascensor, inversorGiro, ...MAQUINAS];
