import { CircuitBuilder, arduinoProgram, withProps } from '@elab/academy';
import alarmaHex from '@elab/arduino/examples/alarma-distancia/alarma-distancia.hex?raw';
import alarmaIno from '@elab/arduino/examples/alarma-distancia/alarma-distancia.ino?raw';
import matrizHex from '@elab/arduino/examples/matriz-corazon/matriz-corazon.hex?raw';
import matrizIno from '@elab/arduino/examples/matriz-corazon/matriz-corazon.ino?raw';
import termometroHex from '@elab/arduino/examples/termometro-lcd/termometro-lcd.hex?raw';
import termometroIno from '@elab/arduino/examples/termometro-lcd/termometro-lcd.ino?raw';
import tiraHex from '@elab/arduino/examples/tira-ws2812/tira-ws2812.hex?raw';
import tiraIno from '@elab/arduino/examples/tira-ws2812/tira-ws2812.ino?raw';
import { between } from '../tutorials/shared';
import { truthColumn } from './digital-kit';
import { DOWN, UP, practiceProject } from './helpers';
import { contactoBano, casaPequena } from './instalaciones';
import type { PracticeProject } from './model';
import { cargadorSolar } from './potencia';
import { addUno, BOTTOM, lcdBelow, RIGHT_X, rowOf, UNO_ID } from './uno-layout';

const REALTIME = { analysis: 'interactive' } as const;
const RUN_STEPS = 'Pulsa **Iniciar simulación** (análisis *Tiempo real*): la placa ejecuta el programa compilado del sketch.';

// ───────────────────────── Transistor como interruptor de un relé ─────────────────────────

const transistorRele: PracticeProject = {
  id: 'transistor-rele-motor',
  level: 'intermedio',
  title: 'Transistor NPN como interruptor de un relé',
  summary: 'Una corriente pequeña en la base activa un relé de 12 V, y el relé arranca un motor.',
  concepts: ['Transistor en conmutación', 'Relé', 'Diodo de rueda libre'],
  explanation: [
    'Con `S1` cerrado, R1 (10 kΩ) da a la base unos 1,1 mA. El transistor se **satura** y deja pasar por la bobina del relé unos 30 mA: más de 25 veces la corriente de base.',
    'La bobina atrae el contacto: `COM` se une con `NO` y el motor recibe los 12 V. El circuito de mando (transistor) y el de potencia (motor) quedan separados.',
    'Al abrir `S1`, la bobina intenta mantener su corriente y genera un pico de tensión que destruiría el transistor. El **diodo de rueda libre** D1 le da un camino y lo absorbe.',
  ],
  steps: ['Simula el **Punto de operación** con el interruptor cerrado.', 'Abre `S1` con el botón ON/OFF del lienzo y vuelve a simular: el relé cae y el motor se para.'],
  expected: 'Con `S1` cerrado, la bobina conduce unos **30 mA** y el motor gira; abierto, todo se para.',
  variations: [
    {
      text: 'Abre `S1`: el relé se desactiva y el motor se detiene.',
      apply: (p) => withProps(p, 's1', { closed: false }),
      checks: [{ kind: 'actuator', label: 'Con S1 abierto el motor está parado', component: 'm1', range: between(-1, 1) }],
    },
    { text: 'Sube R1 a 1 MΩ: la corriente de base ya no basta para saturar el transistor y el relé no llega a activarse.' },
  ],
  project: practiceProject('transistor-rele-motor', 'Transistor y relé', {
    kind: 'analog',
    circuit: new CircuitBuilder()
      .add('v1', 'power.dc-voltage', 0, 0, { voltage: 12 })
      .add('s1', 'electromechanical.switch-spst', 6, 0, { closed: true }, DOWN)
      .add('r1', 'passive.resistor', 6, 8, { resistance: 10_000 }, DOWN)
      .add('q1', 'semiconductor.npn', 16, 14, { model: '2N2222' })
      .add('k1', 'electromechanical.relay', 20, 4, { coilVoltage: 12, coilResistance: 400 })
      .add('d1', 'semiconductor.diode', 16, 8, { model: '1N4007' }, UP)
      .add('m1', 'actuator.dc-motor', 36, 4, {}, DOWN)
      .add('gnd', 'power.ground', 0, 22)
      .chain('v1.+', 's1.1')
      .chain('s1.2', 'r1.1')
      .wire('r1.2', 'q1.B')
      .wire('k1.A1', 'v1.+', [{ x: 20, y: 0 }])
      .wire('d1.K', 'k1.A1', [{ x: 16, y: 2 }, { x: 20, y: 2 }])
      .chain('d1.A', 'k1.A2')
      .chain('q1.C', 'k1.A2')
      .wire('k1.NO', 'm1.+')
      .wire('k1.COM', 'v1.+', [{ x: 30, y: 6 }, { x: 30, y: 24 }, { x: -4, y: 24 }, { x: -4, y: -2 }, { x: 0, y: -2 }])
      .wire('m1.-', 'q1.E', [{ x: 36, y: 20 }, { x: 20, y: 20 }])
      .wire('v1.-', 'q1.E', [{ x: 0, y: 20 }, { x: 20, y: 20 }])
      .wire('v1.-', 'gnd.G')
      .build(),
  }),
  checks: [
    { kind: 'actuator', label: 'La bobina del relé conduce unos 30 mA', component: 'k1', range: between(25e-3, 31e-3) },
    { kind: 'actuator', label: 'El motor gira', component: 'm1', range: between(5000, 30_000) },
  ],
};

// ───────────────────────── Rectificador de onda completa ─────────────────────────

const rectificador: PracticeProject = {
  id: 'rectificador-onda-completa',
  level: 'intermedio',
  title: 'Rectificador de onda completa con filtro',
  summary: 'Transformador, puente de diodos y condensador: de 120 V de alterna a unos 15 V de continua.',
  concepts: ['Transformador', 'Puente de diodos', 'Rizado'],
  explanation: [
    'El transformador reduce la tensión 10 veces: los 170 V de pico de la red (120 V eficaces) se quedan en 17 V de pico.',
    'El **puente de diodos** da la vuelta a los semiciclos negativos: a la salida siempre hay tensión positiva, con dos «jorobas» por ciclo (120 Hz). Cada semiciclo atraviesa dos diodos: se pierden unos 1,4 V.',
    'El **condensador** se carga en cada pico y alimenta la carga entre picos. La caída entre picos es el **rizado**: `ΔV ≈ I / (2 · f · C) = 15 mA / (120 Hz · 1000 µF) ≈ 0,13 V`.',
  ],
  steps: ['El análisis está en **Transitorio** (100 ms).', 'Simula y observa cómo el condensador se carga en los primeros ciclos.', 'Haz zoom sobre la parte final de la curva para ver el rizado.'],
  expected: 'Tras unos ciclos la salida se estabiliza en unos **15,5 V** con muy poco rizado.',
  variations: [
    {
      text: 'Cambia C1 a 100 µF: el rizado se multiplica por 10.',
      apply: (p) => withProps(p, 'c1', { capacitance: 100e-6 }),
      checks: [{ kind: 'reading', label: 'Con 100 µF la tensión baja entre picos', component: 'vm1', at: 0.0925, range: between(13, 15.2) }],
    },
    {
      text: 'Quita el condensador: verás la onda rectificada pura, de 0 a 15,5 V.',
      // 1 nF equivale a no tenerlo y conserva los cables que pasan por sus terminales.
      apply: (p) => withProps(p, 'c1', { capacitance: 1e-9 }),
      checks: [
        { kind: 'reading', label: 'Sin condensador el pico sigue en unos 15,5 V', component: 'vm1', at: 0.0875, range: between(14.8, 16.2) },
        { kind: 'reading', label: 'Sin condensador la tensión cae casi a 0 entre picos', component: 'vm1', at: 0.09167, range: between(-0.1, 1) },
      ],
    },
  ],
  project: practiceProject('rectificador-onda-completa', 'Rectificador', {
    kind: 'analog',
    circuit: new CircuitBuilder()
      .add('v1', 'power.ac-voltage', 0, 0, { amplitude: 170, frequency: 60 })
      .add('t1', 'power.transformer', 6, 0, { ratio: 10 })
      .add('br1', 'semiconductor.bridge-rectifier', 18, 0, { model: '1N4007' })
      .add('c1', 'passive.capacitor-electrolytic', 30, 0, { capacitance: 1000e-6 }, DOWN)
      .add('rl', 'passive.resistor', 36, 0, { resistance: 1000 }, { ...DOWN, ref: 'RL' })
      .add('vm1', 'instrument.voltmeter', 42, 0, {}, DOWN)
      .add('gnd', 'power.ground', 0, 8)
      .add('gnd2', 'power.ground', 30, 8)
      .chain('v1.+', 't1.P1')
      .wire('v1.-', 't1.P2', [{ x: 3, y: 6 }, { x: 3, y: 4 }])
      .chain('t1.S1', 'br1.AC1')
      .chain('t1.S2', 'br1.AC2')
      .chain('br1.+', 'c1.+', 'rl.1', 'vm1.+')
      .wire('br1.-', 'c1.-', [{ x: 26, y: 4 }, { x: 26, y: 6 }])
      .chain('c1.-', 'rl.2', 'vm1.-')
      .wire('c1.-', 'gnd2.G')
      .wire('v1.-', 'gnd.G')
      .build(),
    simulation: { analysis: 'tran', tran: { step: 50e-6, stop: 0.1 } },
  }),
  checks: [
    { kind: 'reading', label: 'Salida de unos 15,5 V en un pico', component: 'vm1', at: 0.0875, range: between(14.8, 16.2) },
    { kind: 'reading', label: 'El rizado es pequeño: entre picos sigue por encima de 14,5 V', component: 'vm1', at: 0.0925, range: between(14.5, 16.2) },
  ],
};

// ───────────────────────── Regulador de 5 V ─────────────────────────

const regulador: PracticeProject = {
  id: 'regulador-5v',
  level: 'intermedio',
  title: 'Regulador de 5 V: 7805 y diodo zener',
  summary: 'Dos formas de obtener 5 V fijos a partir de 12 V: un regulador integrado y un zener.',
  concepts: ['Regulación', '7805', 'Diodo zener'],
  explanation: [
    'El **7805** mantiene 5 V en su salida aunque cambie la tensión de entrada (de 7 a 35 V) o la carga. Necesita unos 2 V de margen y disipa en calor la diferencia: `(12 − 5) V · 23 mA ≈ 0,16 W`.',
    'El **zener** de 5,1 V trabaja en inversa: cuando la tensión llega a su valor, conduce lo necesario para que no suba más. R2 limita su corriente: `(12 − 5,1) / 470 ≈ 14,7 mA`, de los que 5,1 mA van a la carga y el resto al zener.',
    'El zener es barato pero desperdicia corriente y regula peor; el 7805 es la opción habitual para alimentar un Arduino o sensores.',
  ],
  steps: ['Simula el **Punto de operación** y compara VM1 (7805) y VM2 (zener).', 'Cambia la tensión de V1 a 9 V y a 15 V: las dos salidas apenas cambian.'],
  expected: 'VM1 marca **5 V** y VM2 unos **5,1 V**.',
  variations: [
    {
      text: 'Baja la entrada a 9 V: el 7805 sigue dando 5 V.',
      apply: (p) => withProps(p, 'v1', { voltage: 9 }),
      checks: [{ kind: 'reading', label: 'Con 9 V de entrada sigue dando 5 V', component: 'vm1', range: between(4.9, 5.1) }],
    },
    { text: 'Baja la carga del zener (RL2) a 220 Ω: pide más corriente de la que R2 puede dar y la tensión cae por debajo de 5 V.' },
  ],
  project: practiceProject('regulador-5v', 'Regulador de 5 V', {
    kind: 'analog',
    circuit: new CircuitBuilder()
      .add('v1', 'power.dc-voltage', 0, 0, { voltage: 12 })
      .add('u1', 'power.regulator-7805', 6, 0)
      .add('rl1', 'passive.resistor', 16, 0, { resistance: 220 }, { ...DOWN, ref: 'RL1' })
      .add('vm1', 'instrument.voltmeter', 20, 0, {}, DOWN)
      .add('r2', 'passive.resistor', 28, -6, { resistance: 470 })
      .add('d1', 'semiconductor.zener', 38, 6, { voltage: 5.1 }, UP)
      .add('rl2', 'passive.resistor', 42, 0, { resistance: 1000 }, { ...DOWN, ref: 'RL2' })
      .add('vm2', 'instrument.voltmeter', 46, 0, {}, DOWN)
      .add('gnd', 'power.ground', 0, 9)
      .chain('v1.+', 'u1.IN')
      .chain('u1.OUT', 'rl1.1', 'vm1.+')
      .wire('u1.GND', 'v1.-', [{ x: 9, y: 6 }])
      .wire('rl1.2', 'u1.GND', [{ x: 9, y: 6 }])
      .chain('rl1.2', 'vm1.-')
      .wire('v1.+', 'r2.1', [{ x: 0, y: -6 }])
      .wire('r2.2', 'd1.K')
      .chain('d1.K', 'rl2.1', 'vm2.+')
      .chain('vm2.-', 'rl2.2', 'd1.A', 'vm1.-')
      .wire('v1.-', 'gnd.G')
      .build(),
  }),
  engine: 'ngspice',
  checks: [
    { kind: 'reading', label: 'El 7805 da 5 V', component: 'vm1', range: between(4.9, 5.1) },
    { kind: 'reading', label: 'El zener se queda en unos 5,1 V', component: 'vm2', range: between(4.8, 5.4) },
  ],
};

// ───────────────────────── Sumador completo ─────────────────────────

const ADDER_INPUTS = ['A', 'B', 'CI'];

const sumador: PracticeProject = {
  id: 'sumador-completo',
  level: 'intermedio',
  title: 'Compuertas lógicas: sumador completo de 1 bit',
  summary: 'Con dos XOR, dos AND y una OR se suma un bit con acarreo: la pieza básica de toda calculadora.',
  concepts: ['Compuertas', 'Tabla de verdad', 'Aritmética binaria'],
  explanation: [
    'Sumar en binario es como en decimal: `1 + 1 = 10`, se escribe 0 y **se lleva** 1. Un sumador completo suma dos bits (A y B) más el acarreo que llega (CI).',
    'La suma `S` es 1 cuando hay un número impar de unos: `S = A ⊕ B ⊕ CI` (dos XOR).',
    'El acarreo `CO` es 1 cuando al menos dos entradas valen 1: `CO = A·B + CI·(A ⊕ B)`.',
    'Encadenando sumadores (el CO de uno al CI del siguiente) se suman números de varios bits.',
  ],
  steps: ['Elige el análisis **Digital** y abre la **Tabla de verdad**: prueba las 8 combinaciones.', 'Haz clic en las entradas A, B y CI para cambiarlas y mira las sondas.'],
  expected: '`S` vale 01101001 y `CO` 00010111 en las 8 filas de la tabla de verdad.',
  variations: [{ text: 'Copia el circuito cuatro veces y encadena los acarreos: tendrás un sumador de 4 bits (está en el nivel experto, en la ALU).' }],
  project: practiceProject('sumador-completo', 'Sumador completo', {
    kind: 'digital',
    circuit: new CircuitBuilder()
      .add('a', 'logic.input', 0, 0, { value: '1' }, { ref: 'A' })
      .add('b', 'logic.input', 0, 4, { value: '1' }, { ref: 'B' })
      .add('ci', 'logic.input', 0, 12, { value: '0' }, { ref: 'CI' })
      .add('x1', 'logic.xor', 12, 0)
      .add('a1', 'logic.and', 12, 6)
      .add('x2', 'logic.xor', 24, 1)
      .add('a2', 'logic.and', 24, 10)
      .add('o1', 'logic.or', 34, 7)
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
      .wire('a1.Y', 'o1.A')
      .wire('a2.Y', 'o1.B', [{ x: 32, y: 11 }, { x: 32, y: 9 }])
      .wire('x2.Y', 'ps.A')
      .wire('o1.Y', 'pc.A')
      .build(),
    simulation: { analysis: 'digital', digital: { stop: 0.001 } },
  }),
  checks: [
    { kind: 'truth-table', label: 'S = A ⊕ B ⊕ CI', component: 'ps', column: truthColumn(ADDER_INPUTS, (v) => (v['A'] ?? 0) ^ (v['B'] ?? 0) ^ (v['CI'] ?? 0)) },
    {
      kind: 'truth-table',
      label: 'CO = 1 con dos o más unos',
      component: 'pc',
      column: truthColumn(ADDER_INPUTS, (v) => ((v['A'] ?? 0) + (v['B'] ?? 0) + (v['CI'] ?? 0) >= 2 ? 1 : 0)),
    },
  ],
};

// ───────────────────────── Contador con biestables ─────────────────────────

function counterCircuit() {
  const b = new CircuitBuilder()
    .add('clk', 'logic.clock', 0, 0, { frequency: 10 })
    .add('uno', 'logic.input', 0, -8, { value: '1' }, { ref: 'UNO' })
    .add('dsp', 'logic.hex-display', 60, 10);
  [10, 22, 34, 46].forEach((x, i) => {
    b.add(`ff${i}`, 'logic.t-flipflop', x, 0);
    b.wire('uno.Y', `ff${i}.T`, [{ x: x - 2, y: -8 }, { x: x - 2, y: 0 }]);
    b.wire(`ff${i}.Q`, `dsp.D${i}`, [{ x: x + 9, y: 0 }, { x: x + 9, y: 22 - 2 * i }, { x: 58, y: 22 - 2 * i }, { x: 58, y: 10 + 2 * i }]);
    if (i === 0) b.wire('clk.Y', 'ff0.CLK', [{ x: 7, y: 0 }, { x: 7, y: 4 }]);
    else b.wire(`ff${i - 1}.QN`, `ff${i}.CLK`);
  });
  return b.build();
}

const contador: PracticeProject = {
  id: 'contador-flip-flops',
  level: 'intermedio',
  title: 'Contador binario con biestables',
  summary: 'Cuatro biestables T encadenados cuentan de 0 a 15 al ritmo de un reloj.',
  concepts: ['Biestable T', 'Contador asíncrono', 'Binario'],
  explanation: [
    'Un **biestable T** con `T = 1` cambia de estado en cada flanco de subida de su reloj: divide la frecuencia entre 2.',
    'Si el reloj de cada biestable es la salida negada (`QN`) del anterior, el segundo cambia cada 2 pulsos, el tercero cada 4 y el cuarto cada 8. Leídas juntas, las salidas `Q` cuentan en binario.',
    'Se llama **asíncrono** (o de rizado) porque cada biestable cambia un poco después del anterior, no todos a la vez.',
  ],
  steps: ['Elige el análisis **Digital** y simula 2 s.', 'Mira el visualizador hexadecimal y el cronograma de las cuatro salidas.'],
  expected: 'El visualizador cuenta 0, 1, 2… F (15) y vuelve a 0, un número cada 0,1 s.',
  variations: [{ text: 'Cambia la frecuencia del reloj a 1 Hz para verlo contar despacio.' }, { text: 'Une las salidas Q1 y Q3 con una AND a los `R` de todos los biestables: tendrás un contador de 0 a 9 (década).' }],
  project: practiceProject('contador-flip-flops', 'Contador con biestables', { kind: 'digital', circuit: counterCircuit(), simulation: { analysis: 'digital', digital: { stop: 2 } } }),
  checks: [
    { kind: 'hex', label: 'Tras 3 flancos muestra 3', component: 'dsp', at: 0.27, value: 3 },
    { kind: 'hex', label: 'Tras 10 flancos muestra A', component: 'dsp', at: 0.97, value: 10 },
    { kind: 'hex', label: 'Tras 16 flancos vuelve a 0', component: 'dsp', at: 1.57, value: 0 },
  ],
};

// ───────────────────────── Termómetro con LCD ─────────────────────────


function termometroCircuit() {
  const b = addUno(new CircuitBuilder())
    .add('r1', 'passive.resistor', BOTTOM.v5, 38, { resistance: 10_000 }, DOWN)
    .add('th1', 'sensor.ntc', BOTTOM.a0, 46, { temperature: 25, r25: 10_000, beta: 3950 }, DOWN)
    .wire('r1.1', `${UNO_ID}.5V`)
    .wire('r1.2', 'th1.1', [{ x: BOTTOM.v5, y: 46 }])
    .wire('th1.1', `${UNO_ID}.A0`)
    .wire('th1.2', `${UNO_ID}.GND2`, [{ x: BOTTOM.a0, y: 54 }, { x: -6, y: 54 }, { x: -6, y: 16 }, { x: 0, y: 16 }]);
  return lcdBelow(b, 30, 44).build();
}

const termometro: PracticeProject = {
  id: 'termometro-lcd',
  level: 'intermedio',
  title: 'Termómetro con NTC y pantalla LCD',
  summary: 'Un termistor mide la temperatura y el Arduino la muestra en grados en una LCD 16x2.',
  concepts: ['Termistor NTC', 'Ecuación beta', 'I2C', 'LCD'],
  explanation: [
    'Un **termistor NTC** baja su resistencia al calentarse: 10 kΩ a 25 °C. Con una resistencia fija forma un divisor que lee la entrada A0.',
    'Del valor leído se despeja la resistencia del NTC, y de ella la temperatura con la **ecuación beta**: `1/T = 1/T₂₅ + ln(R/R₂₅) / β`, con T en kelvin.',
    'La pantalla LCD habla **I2C**: solo dos cables de datos (SDA en A4 y SCL en A5) más la alimentación.',
  ],
  steps: [RUN_STEPS, 'Selecciona el termistor y cambia su temperatura con el mando del lienzo o en Propiedades.', 'La pantalla y el monitor serie se actualizan dos veces por segundo.'],
  expected: 'Con el termistor a 25 °C la pantalla muestra **T = 25.0 C**; a 40 °C, 40.0 C.',
  variations: [{ text: 'Añade un LED rojo que se encienda por encima de 30 °C.' }, { text: 'Muestra también la temperatura máxima y mínima de la sesión.' }],
  code: { language: 'arduino-cpp', text: termometroIno },
  project: practiceProject('termometro-lcd', 'Termómetro LCD', { kind: 'arduino', circuit: termometroCircuit(), simulation: REALTIME, code: [arduinoProgram(UNO_ID, 'Termómetro', termometroIno, termometroHex)] }),
  checks: [
    { kind: 'arduino', label: 'A 25 °C marca 25 °C', steps: [{ run: 0.8 }, { expectSerialValue: between(24.5, 25.5) }] },
    { kind: 'arduino', label: 'A 40 °C marca 40 °C', steps: [{ sensor: 'th1', value: 40 }, { run: 0.8 }, { expectSerialValue: between(39, 41) }] },
  ],
};

// ───────────────────────── Multivibrador astable ─────────────────────────

const multivibrador: PracticeProject = {
  id: 'multivibrador-astable',
  level: 'intermedio',
  title: 'Multivibrador astable con dos transistores',
  summary: 'Dos LED que se alternan solos, sin microcontrolador: el oscilador clásico de dos transistores.',
  concepts: ['Oscilador', 'Transistor', 'Constante RC'],
  explanation: [
    'Cada transistor apaga al otro a través de un condensador. Cuando Q1 se satura, su colector baja de golpe y el condensador empuja la base de Q2 por debajo de 0 V: Q2 se corta.',
    'Ese condensador se recarga a través de su resistencia de base (47 kΩ) y, al pasar de 0,6 V, Q2 vuelve a conducir y el ciclo se invierte.',
    'Cada mitad dura `t ≈ 0,69 · R · C = 0,69 · 47 kΩ · 10 µF ≈ 0,32 s`: los LED cambian unas tres veces por segundo.',
  ],
  steps: ['El análisis está en **Transitorio** (3 s).', 'Simula y compara las tensiones de los dos colectores: cuando una está baja, la otra está alta.'],
  expected: 'El colector de Q2 alterna entre unos 0,1 V (LED2 encendido) y unos 7,3 V (LED2 apagado: el LED se queda la diferencia hasta 9 V), con un periodo de unos 0,6 s.',
  variations: [{ text: 'Cambia C1 a 22 µF: una de las dos mitades dura el doble y los LED dejan de ser simétricos.' }],
  project: practiceProject('multivibrador-astable', 'Multivibrador astable', {
    kind: 'analog',
    circuit: new CircuitBuilder()
      .add('v1', 'power.dc-voltage', -10, 6, { voltage: 9 })
      .add('rc1', 'passive.resistor', 4, 0, { resistance: 470 }, DOWN)
      .add('led1', 'semiconductor.led', 4, 8, { color: 'rojo' }, DOWN)
      .add('q1', 'semiconductor.npn', 0, 19, { model: '2N3904' })
      .add('rc2', 'passive.resistor', 34, 0, { resistance: 470 }, DOWN)
      .add('led2', 'semiconductor.led', 34, 8, { color: 'verde' }, DOWN)
      .add('q2', 'semiconductor.npn', 38, 19, { model: '2N3904' }, { flipped: true })
      .add('rb1', 'passive.resistor', 14, 0, { resistance: 47_000 }, DOWN)
      .add('rb2', 'passive.resistor', 24, 0, { resistance: 47_000 }, DOWN)
      .add('c1', 'passive.capacitor-electrolytic', 8, 16, { capacitance: 10e-6 })
      .add('c2', 'passive.capacitor-electrolytic', 30, 16, { capacitance: 10e-6, initialVoltage: 0.5 }, { flipped: true })
      .add('vm1', 'instrument.voltmeter', 46, 16, {}, DOWN)
      .add('gnd', 'power.ground', -10, 28)
      .wire('v1.+', 'rc1.1', [{ x: -10, y: 0 }])
      .chain('rc1.1', 'rb1.1', 'rb2.1', 'rc2.1')
      .chain('rc1.2', 'led1.A')
      .chain('led1.K', 'q1.C')
      .chain('rc2.2', 'led2.A')
      .chain('led2.K', 'q2.C')
      .chain('q1.C', 'c1.+')
      .wire('c1.-', 'rb2.2', [{ x: 18, y: 16 }, { x: 18, y: 10 }, { x: 24, y: 10 }])
      .wire('rb2.2', 'q2.B', [{ x: 24, y: 12 }, { x: 40, y: 12 }, { x: 40, y: 19 }])
      .chain('q2.C', 'c2.+')
      .wire('c2.-', 'rb1.2', [{ x: 20, y: 16 }, { x: 20, y: 8 }, { x: 14, y: 8 }])
      .wire('rb1.2', 'q1.B', [{ x: 14, y: 10 }, { x: -2, y: 10 }, { x: -2, y: 19 }])
      .chain('q2.C', 'vm1.+')
      .wire('vm1.-', 'q2.E', [{ x: 46, y: 26 }, { x: 34, y: 26 }])
      .wire('q1.E', 'q2.E', [{ x: 4, y: 26 }, { x: 34, y: 26 }])
      .wire('v1.-', 'q1.E', [{ x: -10, y: 26 }, { x: 4, y: 26 }])
      .wire('v1.-', 'gnd.G')
      .build(),
    simulation: { analysis: 'tran', tran: { step: 1e-3, stop: 3 } },
  }),
  engine: 'ngspice',
  checks: [
    { kind: 'reading', label: 'A los 0,8 s el LED2 está apagado (colector alto)', component: 'vm1', at: 0.8, range: between(6.5, 8) },
    { kind: 'reading', label: 'A los 1,1 s el LED2 se enciende (colector bajo)', component: 'vm1', at: 1.1, range: between(0, 0.5) },
    { kind: 'reading', label: 'Sigue oscilando: alto a los 2 s', component: 'vm1', at: 2, range: between(6.5, 8) },
    { kind: 'reading', label: 'y bajo a los 2,4 s', component: 'vm1', at: 2.4, range: between(0, 0.5) },
  ],
};

// ───────────────────────── Detector de oscuridad con comparador ─────────────────────────

const comparador: PracticeProject = {
  id: 'detector-oscuridad-comparador',
  level: 'intermedio',
  title: 'Detector de oscuridad con comparador',
  summary: 'Un amplificador operacional sin realimentación compara la luz con un umbral ajustable.',
  concepts: ['Comparador', 'Amplificador operacional', 'Umbral'],
  explanation: [
    'Sin realimentación, un amplificador operacional (como el LM358) amplifica la diferencia entre sus entradas unas 100 000 veces: la salida se va a uno de los dos extremos. Es un **comparador**.',
    'La entrada `+` recibe el **umbral** del potenciómetro (4,5 V). La `−` recibe el divisor de la LDR, que baja a oscuras.',
    'Cuando la tensión de la LDR cae por debajo del umbral, `V+ > V−`, la salida sube a 9 V y enciende el LED. A diferencia del transistor solo, el cambio es brusco y el umbral se ajusta con el potenciómetro.',
  ],
  steps: ['Simula el **Punto de operación** con la LDR a 1 lx (oscuro).', 'Sube la luz a 1000 lx y vuelve a simular.', 'Mueve el potenciómetro para cambiar a qué nivel de luz se activa.'],
  expected: 'A oscuras la salida está alta y el LED encendido; con luz, la salida baja y el LED se apaga.',
  variations: [
    {
      text: 'Ilumina la LDR con 1000 lx: el LED se apaga.',
      apply: (p) => withProps(p, 'ldr1', { lux: 1000 }),
      checks: [{ kind: 'led', label: 'Con luz el LED está apagado', component: 'led1', lit: false }],
    },
  ],
  project: practiceProject('detector-oscuridad-comparador', 'Detector de oscuridad', {
    kind: 'analog',
    circuit: new CircuitBuilder()
      .add('v1', 'power.dc-voltage', 0, 0, { voltage: 9 })
      .add('ldr1', 'sensor.ldr', 8, 0, { lux: 1 }, DOWN)
      .add('r1', 'passive.resistor', 8, 8, { resistance: 10_000 }, DOWN)
      .add('rv1', 'passive.potentiometer', 16, 2, { resistance: 10_000, position: 50 }, DOWN)
      .add('u1', 'analog.opamp', 24, 7)
      .add('r2', 'passive.resistor', 34, 7, { resistance: 1000 })
      .add('led1', 'semiconductor.led', 42, 7, { color: 'rojo' }, DOWN)
      .add('vm1', 'instrument.voltmeter', 48, 7, {}, DOWN)
      .add('gnd', 'power.ground', 0, 18)
      .wire('v1.+', 'ldr1.1')
      .chain('ldr1.1', 'rv1.1')
      .wire('rv1.1', 'u1.V+', [{ x: 16, y: 0 }, { x: 27, y: 0 }])
      .chain('ldr1.2', 'r1.1')
      .wire('r1.1', 'u1.IN-', [{ x: 8, y: 6 }, { x: 22, y: 6 }])
      .wire('rv1.W', 'u1.IN+', [{ x: 18, y: 8 }])
      .chain('u1.OUT', 'r2.1')
      .chain('r2.2', 'led1.A')
      .wire('u1.OUT', 'vm1.+', [{ x: 31, y: 4 }, { x: 48, y: 4 }])
      .wire('led1.K', 'v1.-', [{ x: 42, y: 16 }, { x: 0, y: 16 }])
      .wire('vm1.-', 'led1.K', [{ x: 48, y: 16 }, { x: 42, y: 16 }])
      .wire('r1.2', 'v1.-', [{ x: 8, y: 16 }, { x: 0, y: 16 }])
      .wire('rv1.2', 'v1.-', [{ x: 16, y: 16 }, { x: 0, y: 16 }])
      .wire('u1.V-', 'v1.-', [{ x: 27, y: 16 }, { x: 0, y: 16 }])
      .wire('v1.-', 'gnd.G')
      .build(),
  }),
  checks: [
    { kind: 'led', label: 'A oscuras el LED se enciende', component: 'led1', lit: true },
    { kind: 'reading', label: 'La salida del comparador está alta', component: 'vm1', range: between(5, 9.01) },
  ],
};

// ───────────────────────── Multiplexor y decodificador ─────────────────────────

const MUX_INPUTS = ['S1', 'S0', 'D0', 'D1', 'D2', 'D3'];
const sel = (v: Readonly<Record<string, number>>): number => 2 * (v['S1'] ?? 0) + (v['S0'] ?? 0);

/** Decodificador 2→4 (cuatro AND de las selecciones o sus negadas) y multiplexor 4→1 que lo reutiliza. */
function decoderMux() {
  const b = new CircuitBuilder()
    .add('s1', 'logic.input', 0, 0, { value: '1' }, { ref: 'S1' })
    .add('s0', 'logic.input', 0, 4, { value: '0' }, { ref: 'S0' })
    .add('n1', 'logic.not', 10, 10)
    .add('n0', 'logic.not', 10, 14)
    .wire('s1.Y', 'n1.A', [{ x: 6, y: 0 }, { x: 6, y: 10 }])
    .wire('s0.Y', 'n0.A', [{ x: 8, y: 4 }, { x: 8, y: 14 }]);
  // Raíles verticales de las selecciones: S1, /S1, S0, /S0.
  const rail = { S1: 20, NS1: 22, S0: 24, NS0: 26 } as const;
  const source = { S1: 's1.Y', NS1: 'n1.Y', S0: 's0.Y', NS0: 'n0.Y' } as const;
  const sourceY = { S1: 0, NS1: 10, S0: 4, NS0: 14 } as const;
  const terms: readonly (readonly [keyof typeof rail, keyof typeof rail])[] = [
    ['NS1', 'NS0'],
    ['NS1', 'S0'],
    ['S1', 'NS0'],
    ['S1', 'S0'],
  ];
  terms.forEach(([hi, lo], i) => {
    const y = 22 + 10 * i;
    b.add(`dec${i}`, 'logic.and', 32, y);
    b.wire(source[hi], `dec${i}.A`, [{ x: rail[hi], y: sourceY[hi] }, { x: rail[hi], y }]);
    b.wire(source[lo], `dec${i}.B`, [{ x: rail[lo], y: sourceY[lo] }, { x: rail[lo], y: y + 2 }]);
    // Salida del decodificador y puerta del multiplexor con su dato.
    b.add(`y${i}`, 'logic.probe', 44, y - 2, {}, { ref: `Y${i}` });
    b.wire(`dec${i}.Y`, `y${i}.A`, [{ x: 40, y: y + 1 }, { x: 40, y: y - 2 }]);
    b.add(`d${i}`, 'logic.input', 34, y + 5, { value: i % 2 === 0 ? '1' : '0' }, { ref: `D${i}` });
    b.add(`g${i}`, 'logic.and', 48, y + 3);
    b.wire(`dec${i}.Y`, `g${i}.A`, [{ x: 40, y: y + 1 }, { x: 40, y: y + 3 }]);
    b.wire(`d${i}.Y`, `g${i}.B`);
  });
  b.add('o1', 'logic.or', 60, 26).add('o2', 'logic.or', 60, 46).add('o3', 'logic.or', 70, 36);
  b.wire('g0.Y', 'o1.A', [{ x: 56, y: 26 }]);
  b.wire('g1.Y', 'o1.B', [{ x: 57, y: 36 }, { x: 57, y: 28 }]);
  b.wire('g2.Y', 'o2.A', [{ x: 56, y: 46 }]);
  b.wire('g3.Y', 'o2.B', [{ x: 57, y: 56 }, { x: 57, y: 48 }]);
  b.wire('o1.Y', 'o3.A', [{ x: 67, y: 27 }, { x: 67, y: 36 }]);
  b.wire('o2.Y', 'o3.B', [{ x: 67, y: 47 }, { x: 67, y: 38 }]);
  b.add('out', 'logic.probe', 80, 37, {}, { ref: 'OUT' });
  b.wire('o3.Y', 'out.A');
  return b.build();
}

const multiplexor: PracticeProject = {
  id: 'multiplexor-decodificador',
  level: 'intermedio',
  title: 'Multiplexor y decodificador',
  summary: 'Dos entradas de selección eligen una de cuatro salidas (decodificador) o uno de cuatro datos (multiplexor).',
  concepts: ['Decodificador', 'Multiplexor', 'Lógica combinacional'],
  explanation: [
    'El **decodificador 2→4** activa una sola de sus cuatro salidas `Y0…Y3`: la que indica el número binario de `S1 S0`. Cada salida es una AND de las selecciones o de sus negadas: `Y2 = S1 · /S0`.',
    'El **multiplexor 4→1** es un conmutador: deja pasar a `OUT` el dato `D0…D3` elegido por `S1 S0`. Aquí se construye reutilizando el decodificador: cada dato pasa por una AND con su salida `Yi`, y una OR las junta.',
    'Así funcionan, por ejemplo, la selección de memoria en un ordenador y los selectores de canal.',
  ],
  steps: ['Elige el análisis **Digital** y simula.', 'Cambia `S1` y `S0`: se enciende otra `Y` y `OUT` copia otro dato.', 'Abre la tabla de verdad: tiene 64 filas (6 entradas).'],
  expected: 'Con `S1 = 1` y `S0 = 0` se activa `Y2` y `OUT` vale lo mismo que `D2` (1).',
  variations: [{ text: 'Añade una entrada de habilitación (EN) que entre en las cuatro AND del decodificador.' }],
  project: practiceProject('multiplexor-decodificador', 'Multiplexor y decodificador', { kind: 'digital', circuit: decoderMux(), simulation: { analysis: 'digital', digital: { stop: 0.001 } } }),
  checks: [
    { kind: 'logic', label: 'S1 S0 = 10 activa Y2', component: 'y2', at: 0.0005, value: 1 },
    { kind: 'logic', label: 'Y0 está inactiva', component: 'y0', at: 0.0005, value: 0 },
    { kind: 'logic', label: 'OUT copia D2', component: 'out', at: 0.0005, value: 1 },
    { kind: 'truth-table', label: 'OUT = D(S1 S0) en las 64 combinaciones', component: 'out', column: truthColumn(MUX_INPUTS, (v) => v[`D${sel(v)}`] ?? 0) },
    { kind: 'truth-table', label: 'Y3 = S1 · S0', component: 'y3', column: truthColumn(MUX_INPUTS, (v) => (sel(v) === 3 ? 1 : 0)) },
  ],
};

// ───────────────────────── Registro de desplazamiento (Johnson) ─────────────────────────

function johnsonCircuit() {
  const b = new CircuitBuilder().add('clk', 'logic.clock', 0, 4, { frequency: 4 });
  const xs = [10, 24, 38, 52];
  xs.forEach((x, i) => {
    b.add(`ff${i}`, 'logic.d-flipflop', x, 0);
    b.add(`p${i}`, 'logic.probe', x + 11, -6, {}, { ref: `L${i + 1}` });
    b.wire(`ff${i}.Q`, `p${i}.A`, [{ x: x + 9, y: 0 }, { x: x + 9, y: -6 }]);
    b.wire('clk.Y', `ff${i}.CLK`, [{ x: 7, y: 4 }, { x: 7, y: 12 }, { x: x - 2, y: 12 }, { x: x - 2, y: 4 }]);
    if (i > 0) b.wire(`ff${i - 1}.Q`, `ff${i}.D`);
  });
  // Realimentación negada: el último biestable vuelve al primero por QN.
  b.wire('ff3.QN', 'ff0.D', [{ x: 62, y: 4 }, { x: 62, y: 16 }, { x: 4, y: 16 }, { x: 4, y: 0 }]);
  return b.build();
}

const ledsAt = (t: number, pattern: string) =>
  [...pattern].map((c, i) => ({ kind: 'logic' as const, label: `A los ${t} s, L${i + 1} = ${c}`, component: `p${i}`, at: t, value: (c === '1' ? 1 : 0) as 0 | 1 }));

const johnson: PracticeProject = {
  id: 'registro-desplazamiento',
  level: 'intermedio',
  title: 'Registro de desplazamiento: luces que corren',
  summary: 'Cuatro biestables D en cadena desplazan un bit en cada pulso de reloj, como las luces del «coche fantástico».',
  concepts: ['Biestable D', 'Registro de desplazamiento', 'Contador Johnson'],
  explanation: [
    'Un **biestable D** copia su entrada `D` en la salida `Q` en cada flanco de reloj. Si la `Q` de cada uno entra en la `D` del siguiente, los bits avanzan un puesto por pulso: es un **registro de desplazamiento**.',
    'Aquí el último biestable vuelve al primero **negado** (`QN`): es un **contador Johnson**. Los unos van entrando hasta llenar el registro y luego entran ceros: 0000, 1000, 1100, 1110, 1111, 0111, 0011, 0001 y vuelta a empezar.',
    'Con 4 biestables da 8 estados sin necesidad de decodificar nada.',
  ],
  steps: ['Elige el análisis **Digital** y simula 4 s.', 'Mira el cronograma de las cuatro sondas L1–L4: las luces se llenan y se vacían.'],
  expected: 'Las sondas recorren 1000, 1100, 1110, 1111, 0111, 0011, 0001, 0000, con un estado nuevo en cada flanco del reloj (cada 0,25 s).',
  variations: [{ text: 'Cambia la realimentación de `QN` a `Q`: el registro se queda en 0000 para siempre (sin un 1 inicial no hay nada que desplazar).' }],
  project: practiceProject('registro-desplazamiento', 'Registro de desplazamiento', { kind: 'digital', circuit: johnsonCircuit(), simulation: { analysis: 'digital', digital: { stop: 4 } } }),
  checks: [...ledsAt(0.35, '1000'), ...ledsAt(1.1, '1111'), ...ledsAt(1.6, '0011')],
};

// ───────────────────────── Alarma de distancia ─────────────────────────

function alarmaCircuit() {
  const pins = [4, 5];
  const busX = RIGHT_X + 16;
  const rowLed = rowOf(5, pins);
  const rowBz = rowOf(4, pins);
  return addUno(new CircuitBuilder())
    .add('us1', 'sensor.ultrasonic', 14, 10, { distance: 50 }, { flipped: true })
    .wire('us1.TRIG', `${UNO_ID}.D9`, [{ x: 12, y: 17 }, { x: 10, y: 17 }])
    .wire('us1.ECHO', `${UNO_ID}.D10`, [{ x: 10, y: 16 }, { x: 8, y: 16 }])
    .wire('us1.GND', `${UNO_ID}.GND2`, [{ x: 8, y: 12 }, { x: 0, y: 12 }])
    .wire('us1.VCC', `${UNO_ID}.5V`, [{ x: 14, y: 8 }, { x: -4, y: 8 }, { x: -4, y: 38 }, { x: BOTTOM.v5, y: 38 }])
    .add('bz1', 'actuator.buzzer', RIGHT_X, rowBz)
    .wire('bz1.+', `${UNO_ID}.D4`)
    .add('r1', 'passive.resistor', RIGHT_X, rowLed, { resistance: 220 })
    .add('led1', 'semiconductor.led', RIGHT_X + 8, rowLed, { color: 'rojo' })
    .wire('r1.1', `${UNO_ID}.D5`)
    .wire('r1.2', 'led1.A')
    .wire('bz1.-', 'led1.K', [{ x: busX, y: rowBz }, { x: busX, y: rowLed }])
    .wire('led1.K', `${UNO_ID}.GND`, [{ x: busX, y: rowLed }, { x: busX, y: 40 }, { x: BOTTOM.gnd, y: 40 }])
    .build();
}

const alarma: PracticeProject = {
  id: 'alarma-distancia-hcsr04',
  level: 'intermedio',
  title: 'Sensor de distancia HC-SR04 con alarma',
  summary: 'Un sensor de ultrasonidos mide la distancia y dispara una alarma si algo se acerca a menos de 20 cm.',
  concepts: ['Ultrasonidos', 'pulseIn()', 'Umbral'],
  explanation: [
    'El HC-SR04 emite un chasquido de ultrasonidos cuando recibe un pulso de 10 µs en `TRIG`, y mantiene `ECHO` en alto el tiempo que tarda el eco en volver.',
    'El sonido recorre 343 m/s: ida y vuelta, cada centímetro son unos 58 µs. `pulseIn()` mide ese pulso y el programa lo divide entre 58.',
    'Si la distancia baja de 20 cm se encienden el LED y el zumbador. Es el principio de los sensores de aparcamiento.',
  ],
  steps: [RUN_STEPS, 'Selecciona el sensor y baja la distancia a 10 cm.', 'Observa el LED, el zumbador y el monitor serie.'],
  expected: 'A 50 cm la alarma está apagada; a 10 cm se encienden el LED y el zumbador.',
  variations: [{ text: 'Haz que el zumbador pite más rápido cuanto más cerca esté el obstáculo, como en un coche.' }],
  code: { language: 'arduino-cpp', text: alarmaIno },
  project: practiceProject('alarma-distancia-hcsr04', 'Alarma de distancia', { kind: 'arduino', circuit: alarmaCircuit(), simulation: REALTIME, code: [arduinoProgram(UNO_ID, 'Alarma', alarmaIno, alarmaHex)] }),
  checks: [
    { kind: 'arduino', label: 'A 50 cm no hay alarma', steps: [{ run: 0.5 }, { expectSerialValue: between(49, 51) }, { run: 0.3 }, { expectLed: 'led1', lit: false }] },
    {
      kind: 'arduino',
      label: 'A 10 cm suena la alarma',
      steps: [{ sensor: 'us1', value: 10 }, { run: 0.5 }, { expectSerial: 'ALARMA' }, { expectSerialValue: between(9, 11) }, { run: 0.3 }, { expectLed: 'led1', lit: true }, { expectPin: 'D4', level: 'high' }],
    },
  ],
};

// ───────────────────────── Matriz de LED 8x8 ─────────────────────────

/** Filas R1–R8 a D13…D6; columnas C1–C4 a D5…D2 y C5–C8 a A3…A0 (como en el sketch). */
function matrizCircuit() {
  const mx = 40;
  const my = -34;
  const b = addUno(new CircuitBuilder()).add('mx1', 'display.led-matrix', mx, my, { color: 'rojo' });
  for (let r = 1; r <= 8; r++) b.wire(`mx1.R${r}`, `${UNO_ID}.D${14 - r}`);
  for (let c = 1; c <= 8; c++) {
    const cx = mx + 2 * c;
    b.add(`rc${c}`, 'passive.resistor', cx, my + 18, { resistance: 220 }, DOWN);
    b.wire(`mx1.C${c}`, `rc${c}.1`);
    if (c <= 4) {
      const pin = 6 - c;
      const level = -8 + 2 * c;
      b.wire(`rc${c}.2`, `${UNO_ID}.D${pin}`, [
        { x: cx, y: level },
        { x: 2 + (13 - pin) * 2, y: level },
      ]);
    } else {
      const a = 8 - c;
      const level = 38 + 2 * (3 - a);
      b.wire(`rc${c}.2`, `${UNO_ID}.A${a}`, [
        { x: cx, y: level },
        { x: BOTTOM.a0 + 2 * a, y: level },
      ]);
    }
  }
  return b.build();
}

const matriz: PracticeProject = {
  id: 'matriz-led-8x8',
  level: 'intermedio',
  title: 'Matriz LED 8x8 con animación',
  summary: 'Un corazón que late en 64 LED controlados con solo 16 pines gracias a la multiplexación.',
  concepts: ['Multiplexación', 'Persistencia de la visión', 'Bits'],
  explanation: [
    'Los 64 LED están en una rejilla: los ánodos de cada fila unidos (R1–R8) y los cátodos de cada columna (C1–C8). Un LED se enciende si su fila está a 5 V y su columna a 0 V.',
    'No se pueden encender todas las filas a la vez sin mezclar imágenes, así que se activan **de una en una** durante 1,5 ms. Las 8 filas se recorren 80 veces por segundo y el ojo ve la imagen completa: **persistencia de la visión**.',
    'Cada imagen es un array de 8 bytes, uno por fila; cada bit dice si el LED de esa columna se enciende. Las resistencias de 220 Ω van en las columnas.',
  ],
  steps: [RUN_STEPS, 'Mira la matriz: el corazón cambia de tamaño cada medio segundo.'],
  expected: 'El corazón grande y el pequeño se alternan cada 0,5 s.',
  variations: [{ text: 'Dibuja tu propia animación: una flecha que se desplaza o una cara sonriente que guiña un ojo.' }],
  code: { language: 'arduino-cpp', text: matrizIno },
  project: practiceProject('matriz-led-8x8', 'Matriz LED 8x8', { kind: 'arduino', circuit: matrizCircuit(), simulation: REALTIME, code: [arduinoProgram(UNO_ID, 'Matriz', matrizIno, matrizHex)] }),
  checks: [
    { kind: 'arduino', label: 'Alterna el corazón grande y el pequeño', steps: [{ run: 0.3 }, { expectSerial: 'Corazon grande' }, { run: 0.5 }, { expectSerial: 'Corazon pequeno' }] },
    { kind: 'arduino', label: 'Barre las filas: la fila 1 se activa', steps: [{ run: 0.1 }, { run: 0.1 }, { expectLed: 'mx1', lit: true }] },
  ],
};

// ───────────────────────── Tira WS2812 ─────────────────────────

function tiraCircuit() {
  return addUno(new CircuitBuilder())
    .add('tira', 'display.ws2812-strip', 30, 8, { count: 8 })
    .wire('tira.DIN', `${UNO_ID}.D6`)
    .wire('tira.GND', `${UNO_ID}.GND2`, [{ x: 28, y: 8 }, { x: 28, y: 2 }, { x: 0, y: 2 }])
    .wire('tira.VCC', `${UNO_ID}.5V`, [{ x: 26, y: 10 }, { x: 26, y: 4 }, { x: -4, y: 4 }, { x: -4, y: 38 }, { x: BOTTOM.v5, y: 38 }])
    .build();
}

const tira: PracticeProject = {
  id: 'tira-ws2812-arcoiris',
  level: 'intermedio',
  title: 'Tira WS2812 con efecto arcoíris',
  summary: 'Ocho LED RGB direccionables con un solo cable de datos: un arcoíris que avanza.',
  concepts: ['LED direccionables', 'Protocolo serie', 'Color RGB'],
  explanation: [
    'Cada LED WS2812 lleva dentro un pequeño controlador. Todos comparten un único cable de datos: el primero se queda con los primeros 24 bits (verde, rojo y azul) y pasa el resto al siguiente.',
    'Los bits se distinguen por la **duración del pulso**: unos 0,8 µs en alto es un 1 y 0,3 µs un 0. Por eso el programa escribe directamente en el puerto (`PORTD`) contando ciclos de reloj, sin interrupciones.',
    'Cada medio segundo los colores se desplazan un puesto.',
  ],
  steps: [RUN_STEPS, 'Mira la tira: el arcoíris avanza un LED cada medio segundo.'],
  expected: 'Los 8 LED muestran rojo, naranja, amarillo, verde, cian, azul, violeta y rosa, y el patrón avanza.',
  variations: [{ text: 'Cambia la tabla `COLORES` para hacer un efecto de «respiración» que suba y baje el brillo.' }],
  code: { language: 'arduino-cpp', text: tiraIno },
  project: practiceProject('tira-ws2812-arcoiris', 'Tira WS2812', { kind: 'arduino', circuit: tiraCircuit(), simulation: REALTIME, code: [arduinoProgram(UNO_ID, 'Tira WS2812', tiraIno, tiraHex)] }),
  checks: [{ kind: 'arduino', label: 'El programa envía datos y deja la línea en reposo', steps: [{ run: 0.3 }, { expectPin: 'D6', level: 'low' }] }],
};

export const INTERMEDIO: readonly PracticeProject[] = [
  transistorRele,
  rectificador,
  regulador,
  cargadorSolar,
  sumador,
  contador,
  termometro,
  multivibrador,
  comparador,
  multiplexor,
  johnson,
  alarma,
  matriz,
  tira,
  contactoBano,
  casaPequena,
];
