import { CircuitBuilder, arduinoProgram, withProps } from '@elab/academy';
import impresoraHex from '@elab/arduino/examples/impresora-3d/impresora-3d.hex?raw';
import impresoraIno from '@elab/arduino/examples/impresora-3d/impresora-3d.ino?raw';
import respiradorHex from '@elab/arduino/examples/respirador-maqueta/respirador-maqueta.hex?raw';
import respiradorIno from '@elab/arduino/examples/respirador-maqueta/respirador-maqueta.ino?raw';
import { between } from '../tutorials/shared';
import { DOWN, practiceProject } from './helpers';
import type { PracticeProject } from './model';
import { UNO_ID, addUno } from './uno-layout';

/**
 * Máquinas completas con Arduino: la maqueta de un respirador y una impresora 3D. Tienen
 * tantas conexiones que se dibujan por bloques unidos con etiquetas de red, como en los
 * esquemas profesionales: los terminales con el mismo nombre están conectados.
 */
const REALTIME = { analysis: 'interactive' } as const;
const LABELS_STEP = 'El esquema está dividido en bloques: los terminales con el mismo nombre (por ejemplo, `5V`) están unidos aunque no se dibuje el cable.';

/** Etiqueta los pines del Uno en escalera para que los nombres no se tapen. */
function labelUno(b: CircuitBuilder, top: Readonly<Record<string, string>>, bottom: Readonly<Record<string, string>>): CircuitBuilder {
  for (const [pins, dir] of [[top, -1], [bottom, 1]] as const) {
    // De izquierda a derecha en la placa: el de más a la izquierda sale más lejos.
    const entries = Object.entries(pins);
    entries.forEach(([pin, name], i) => b.label(`${UNO_ID}.${pin}`, name, 0, dir * 2 * (entries.length - i)));
  }
  return b;
}

/** Pone un símbolo de masa en (x, y) y lo une al pin. */
function ground(b: CircuitBuilder, id: string, pin: string, x: number, y: number): CircuitBuilder {
  return b.add(id, 'power.ground', x, y).wire(pin, `${id}.G`);
}

function lcd(b: CircuitBuilder, x: number, y: number): CircuitBuilder {
  return b
    .add('lcd1', 'display.lcd-i2c', x, y)
    .label('lcd1.GND', 'GND', -6, 0)
    .label('lcd1.VCC', '5V', -6, 0)
    .label('lcd1.SDA', 'SDA', -6, 0)
    .label('lcd1.SCL', 'SCL', -6, 0);
}

// ───────────────────────── Maqueta de respirador ─────────────────────────

function respiradorCircuit() {
  const b = addUno(new CircuitBuilder());
  labelUno(
    b,
    { D9: 'SERVO', D8: 'ZUMBADOR', D7: 'LED_VERDE', D5: 'AIRE', D4: 'LED_ROJO', D2: 'SILENCIO' },
    { '5V': '5V', GND: 'GND', A0: 'PRESION', A1: 'FRECUENCIA', A2: 'PIP', A4: 'SDA', A5: 'SCL' },
  );
  // Mandos y pantalla, a la izquierda.
  b.add('rv1', 'passive.potentiometer', -30, -6, { position: 25 }, { ref: 'FRECUENCIA' })
    .label('rv1.W', 'FRECUENCIA', 0, -3)
    .label('rv1.1', 'GND', -5, 0)
    .label('rv1.2', '5V', 3, 0)
    .add('rv2', 'passive.potentiometer', -30, 10, { position: 50 }, { ref: 'PIP' })
    .label('rv2.W', 'PIP', 0, -3)
    .label('rv2.1', 'GND', -5, 0)
    .label('rv2.2', '5V', 3, 0)
    .add('sw1', 'electromechanical.pushbutton', -30, 25, {}, { ref: 'SILENCIAR' })
    .label('sw1.1', 'SILENCIO', -10, 0)
    .label('sw1.2', 'GND', 3, 0);
  lcd(b, -30, 36);
  // Avisos, a la derecha.
  for (const [id, name, color, y] of [['1', 'LED_VERDE', 'verde', 0], ['2', 'LED_ROJO', 'rojo', 10]] as const) {
    b.add(`r${id}`, 'passive.resistor', 56, y, { resistance: 220 })
      .add(`led${id}`, 'semiconductor.led', 64, y, { color })
      .label(`r${id}.1`, name, -10, 0)
      .wire(`r${id}.2`, `led${id}.A`)
      .label(`led${id}.K`, 'GND', 3, 0);
  }
  b.add('bz1', 'actuator.buzzer', 56, 18)
    .label('bz1.+', 'ZUMBADOR', -10, 0)
    .label('bz1.-', 'GND', 3, 0)
    // Servo del brazo, con su propia fuente.
    .add('m1', 'actuator.servo', 56, 25)
    .label('m1.GND', 'GND', -10, 0)
    .label('m1.VCC', '5V_SERVO', -10, 0)
    .label('m1.SIG', 'SERVO', -10, 0)
    .add('v1', 'power.dc-voltage', 80, 22, { voltage: 5 })
    .label('v1.+', '5V_SERVO', 0, -3);
  ground(b, 'gnd1', 'v1.-', 80, 31);
  // Pulmón: la resistencia es la vía aérea y el condensador, la elasticidad. FUGA suelta la manguera y TOS simula una tos.
  b.add('ra', 'passive.resistor', 14, 58, { resistance: 10_000 }, { ref: 'VIA_AEREA' })
    .label('ra.1', 'AIRE', -6, 0)
    .add('ca', 'passive.capacitor-electrolytic', 24, 58, { capacitance: 47e-6 }, { ...DOWN, ref: 'PULMON' })
    .add('s1', 'electromechanical.switch-spst', 38, 58, {}, { ...DOWN, ref: 'FUGA' })
    .add('rf', 'passive.resistor', 38, 64, { resistance: 1000 }, { ...DOWN, ref: 'R3' })
    .add('sw2', 'electromechanical.pushbutton', 46, 42, {}, { ...DOWN, ref: 'TOS' })
    .add('rt', 'passive.resistor', 46, 48, { resistance: 1000 }, { ...DOWN, ref: 'R4' })
    .add('vm1', 'instrument.voltmeter', 56, 58, {}, DOWN)
    .chain('ra.2', 'ca.+', 's1.1')
    .chain('s1.2', 'rf.1')
    .label('sw2.1', '5V', 0, -2)
    .chain('sw2.2', 'rt.1')
    .wire('rt.2', 's1.1', [{ x: 46, y: 58 }])
    .wire('rt.2', 'vm1.+', [{ x: 46, y: 58 }])
    .label('vm1.+', 'PRESION', 4, 0);
  ground(b, 'gnd2', 'ca.-', 24, 66);
  ground(b, 'gnd3', 'rf.2', 38, 72);
  ground(b, 'gnd4', 'vm1.-', 56, 66);
  return b.build();
}

const respirador: PracticeProject = {
  id: 'maqueta-respirador',
  level: 'experto',
  title: 'Maqueta de un respirador (solo didáctica)',
  summary: 'Cómo funciona por dentro un respirador: ciclos de aire, control de la presión y alarmas. No es un equipo médico y no se puede usar con personas.',
  concepts: ['Lazo cerrado', 'Alarmas', 'Servomotor', 'Pulmón como circuito RC', 'Seguridad'],
  explanation: [
    '**Aviso: es una maqueta para aprender. No la conectes nunca a una persona ni a un animal.** Un respirador de verdad necesita sensores duplicados, válvulas de seguridad mecánicas, batería, filtros, ensayos y certificación médica: un fallo pequeño puede matar.',
    'Un respirador repite dos fases. En la **inspiración** empuja aire hasta una presión máxima (**PIP**); en la **espiración** deja de empujar y el aire sale solo, pero sin bajar de una presión mínima (**PEEP**, aquí 5 cmH2O) que mantiene abiertos los pulmones. La espiración dura el doble que la inspiración.',
    'El pulmón se imita con un **circuito RC**: la tensión de `PULMON` es la presión (0 a 5 V = 0 a 50 cmH2O), la resistencia `VIA_AEREA` es lo que cuesta pasar el aire y la capacidad es la elasticidad. Con 10 kΩ y 47 µF la constante de tiempo es de 0,47 s, parecida a la de un adulto.',
    'El Arduino mide la presión en A0 y corrige la potencia del aire (PWM del pin 5) según lo que falta para la consigna: es un **lazo cerrado**. A la vez, el servo mueve el brazo que en una maqueta física aprieta una bolsa.',
    'Las **alarmas** son lo más importante. Si al acabar la inspiración no se ha llegado al 60 % de la presión pedida, el aire se escapa: **presión baja**. Si pasa de 40 cmH2O, el aire se corta en el acto: **presión alta**. El silencio dura 20 s: si el problema sigue, vuelve a sonar.',
    'Para una maqueta física, cambia el circuito RC por un sensor de presión MPX5010DP conectado a A0 (y ajusta la conversión en `leerPresion`) y aprieta con el servo un globo o una bolsa de prueba.',
  ],
  steps: [
    LABELS_STEP,
    'Pulsa **Iniciar simulación** (análisis *Tiempo real*). Tras el aviso inicial, la pantalla muestra la frecuencia, la PIP y la presión.',
    'Mira el servo y el voltímetro VM1: la presión sube a unos 20 cmH2O (2 V) y baja a 5 (0,5 V).',
    'Gira los mandos `FRECUENCIA` y `PIP`: el cambio se aplica en la respiración siguiente.',
    'Cierra el interruptor `FUGA` (manguera suelta): salta la alarma de presión baja. Ábrelo y se resuelve sola.',
    'Mantén pulsado `TOS`: la presión se dispara, el aire se corta y salta la alarma de presión alta.',
  ],
  expected: 'Unas **15 respiraciones por minuto** entre **5 y 20 cmH2O**, y una alarma con luz roja, zumbador y texto cuando hay una fuga o demasiada presión.',
  variations: [
    {
      text: 'Pulmón rígido: baja `PULMON` a 22 µF. La presión sube y baja más deprisa, pero el lazo la mantiene en 20 cmH2O.',
      apply: (p) => withProps(p, 'ca', { capacitance: 22e-6 }),
      checks: [{ kind: 'arduino', label: 'La presión sigue llegando a 20 cmH2O', steps: [{ run: 2.6 }, { expectSerialValue: between(18.5, 21.5) }] }],
    },
    {
      text: 'Vía aérea obstruida: sube `VIA_AEREA` a 220 kΩ. El aire no llega a tiempo y salta la alarma de presión baja.',
      apply: (p) => withProps(p, 'ra', { resistance: 220_000 }),
      checks: [{ kind: 'arduino', label: 'Salta la alarma de presión baja', steps: [{ run: 3.4 }, { expectSerial: 'ALARMA: PRESION BAJA' }, { expectLed: 'led2', lit: true }] }],
    },
    { text: 'Añade al programa una alarma de apnea: que avise si pasan más de 10 s sin una respiración completa.' },
  ],
  code: { language: 'arduino-cpp', text: respiradorIno },
  project: practiceProject('maqueta-respirador', 'Maqueta de respirador (no médica)', {
    kind: 'arduino',
    circuit: respiradorCircuit(),
    simulation: REALTIME,
    code: [arduinoProgram(UNO_ID, 'Maqueta de respirador', respiradorIno, respiradorHex)],
  }),
  checks: [
    {
      kind: 'arduino',
      label: 'Inspira hasta 20 cmH2O y espira hasta 5',
      steps: [
        { run: 2.6 },
        { expectSerial: 'MAQUETA DIDACTICA: NO USAR CON PERSONAS' },
        { expectSerialValue: between(18.5, 21.5) },
        { expectLed: 'led1', lit: true },
        { expectLed: 'led2', lit: false },
        { run: 2.6 },
        { expectSerialValue: between(4, 6.5) },
        { run: 0.05 },
        { expectLed: 'led1', lit: false },
      ],
    },
    {
      kind: 'arduino',
      label: 'Avisa si la manguera se suelta y se recupera al conectarla',
      steps: [
        { run: 2 },
        { press: 's1', closed: true },
        { run: 1.5 },
        { expectSerial: 'ALARMA: PRESION BAJA' },
        { expectLed: 'led2', lit: true },
        { press: 's1', closed: false },
        { run: 4 },
        { expectSerial: 'Alarma resuelta' },
        { run: 0.05 },
        { expectLed: 'led2', lit: false },
      ],
    },
    {
      kind: 'arduino',
      label: 'Corta el aire si la presión es demasiado alta',
      steps: [
        { run: 2 },
        { press: 'sw2', closed: true },
        { run: 0.4 },
        { expectSerial: 'ALARMA: PRESION ALTA' },
        { expectLed: 'led2', lit: true },
        { press: 'sw2', closed: false },
        { run: 2 },
        { expectSerialValue: between(0, 2) },
      ],
    },
  ],
};

// ───────────────────────── Impresora 3D ─────────────────────────

/** MOSFET que enciende un calefactor de 12 V, con una resistencia que lo apaga si el pin queda al aire. */
function heater(b: CircuitBuilder, n: number, x: number, y: number, name: string, ref: string, ohms: number): CircuitBuilder {
  b.add(`h${n}`, 'passive.resistor', x + 4, y, { resistance: ohms }, { ...DOWN, ref })
    .add(`q${n}`, 'semiconductor.nmos', x, y + 10, { model: 'IRLZ44N' })
    .add(`rg${n}`, 'passive.resistor', x - 4, y + 12, { resistance: 10_000 }, { ...DOWN, ref: `R${n}` })
    .label(`h${n}.1`, '12V', 0, -2)
    .wire(`h${n}.2`, `q${n}.D`)
    .wire(`q${n}.G`, `rg${n}.1`, [{ x: x - 4, y: y + 10 }])
    .label(`rg${n}.1`, name, -10, -2);
  ground(b, `gq${n}`, `q${n}.S`, x + 4, y + 18);
  return ground(b, `gg${n}`, `rg${n}.2`, x - 4, y + 20);
}

const AXES = [
  { id: 'mx', name: 'X', x: 56, y: -16 },
  { id: 'my', name: 'Y', x: 90, y: -16 },
  { id: 'mz', name: 'Z', x: 56, y: 12 },
  { id: 'me', name: 'E', x: 90, y: 12 },
] as const;

function impresoraCircuit() {
  const b = addUno(new CircuitBuilder());
  labelUno(
    b,
    { D13: 'DIR_E', D12: 'STEP_E', D11: 'FIN_Z', D10: 'FIN_Y', D9: 'FIN_X', D8: 'EN', D7: 'DIR_Z', D6: 'DIR_Y', D5: 'DIR_X', D4: 'STEP_Z', D3: 'STEP_Y', D2: 'STEP_X' },
    { '5V': '5V', GND: 'GND', A0: 'T_BOQUILLA', A1: 'T_CAMA', A2: 'BOQUILLA', A3: 'CAMA', A4: 'SDA', A5: 'SCL' },
  );
  for (const { id, name, x, y } of AXES) {
    b.add(id, 'actuator.stepper-a4988', x, y, {}, { ref: `EJE_${name}` })
      .label(`${id}.EN`, 'EN', -8, 0)
      // MS1 a MS3 a masa: paso completo.
      .chain(`${id}.MS1`, `${id}.MS2`, `${id}.MS3`)
      .label(`${id}.MS3`, 'GND', -8, 0)
      .label(`${id}.STEP`, `STEP_${name}`, -8, 0)
      .label(`${id}.DIR`, `DIR_${name}`, -8, 0)
      .label(`${id}.VCC`, '5V', -8, 0)
      .label(`${id}.GND`, 'GND', -8, 0)
      .label(`${id}.VMOT`, '12V', -8, 0);
  }
  // Finales de carrera y pantalla, a la izquierda.
  (['X', 'Y', 'Z'] as const).forEach((axis, i) => {
    const id = `f${axis.toLowerCase()}`;
    b.add(id, 'electromechanical.pushbutton', -30, 8 + 8 * i, {}, { ref: `FIN_${axis}` })
      .label(`${id}.1`, `FIN_${axis}`, -8, 0)
      .label(`${id}.2`, 'GND', 3, 0);
  });
  lcd(b, -30, 34);
  // Fuente de 12 V con fusible.
  b.add('v1', 'power.dc-voltage', -30, 60, { voltage: 12 })
    .add('f1', 'passive.fuse', -26, 60, { rating: 20, resistance: 0.005 })
    .wire('v1.+', 'f1.1')
    .label('f1.2', '12V', 3, 0);
  ground(b, 'gnd1', 'v1.-', -30, 68);
  heater(b, 1, 12, 62, 'BOQUILLA', 'CALEFACTOR', 3.6);
  heater(b, 2, 40, 62, 'CAMA', 'CAMA', 1.2);
  // Boquilla: R3 y C1 imitan cómo se calienta y se enfría el bloque de metal.
  b.add('r1', 'passive.resistor', 68, 62, { resistance: 10_000 }, { ref: 'R3' })
    .label('r1.1', 'BOQUILLA', -9, 0)
    .add('c1', 'passive.capacitor-electrolytic', 78, 62, { capacitance: 330e-6 }, { ...DOWN, ref: 'C1' })
    .wire('r1.2', 'c1.+')
    .label('c1.+', 'T_BOQUILLA', 4, 0);
  ground(b, 'gnd2', 'c1.-', 78, 70);
  // Cama: termistor de 100 kΩ con 4,7 kΩ a 5 V, como en las impresoras reales.
  b.add('r2', 'passive.resistor', 102, 54, { resistance: 4700 }, { ...DOWN, ref: 'R4' })
    .add('th1', 'sensor.ntc', 102, 62, { temperature: 60, r25: 100_000 }, DOWN)
    .label('r2.1', '5V', 0, -2)
    .wire('r2.2', 'th1.1')
    .label('th1.1', 'T_CAMA', 4, 0);
  ground(b, 'gnd3', 'th1.2', 102, 70);
  return b.build();
}

const impresora: PracticeProject = {
  id: 'impresora-3d',
  level: 'experto',
  title: 'Impresora 3D controlada con Arduino',
  summary: 'Cuatro motores NEMA 17, boquilla y cama calientes, finales de carrera y un programa que lee G-code e imprime una pieza de tres capas.',
  concepts: ['G-code', 'Motores paso a paso', 'Interpolación de ejes', 'Control de temperatura', 'Protección térmica'],
  explanation: [
    'Una impresora 3D dibuja la pieza capa a capa con plástico fundido. Tres motores mueven los ejes **X**, **Y** y **Z** y un cuarto, el **extrusor** (E), empuja el filamento hacia la boquilla caliente.',
    'Cada motor tiene su driver **A4988**: un pulso en `STEP` avanza un paso y `DIR` elige el sentido. Con 200 pasos por vuelta y una polea de 40 mm por vuelta salen **5 pasos por milímetro** en X e Y; el husillo de Z da 25. Los pines son los de la placa **CNC Shield** para Arduino Uno.',
    'La pieza llega en **G-code**: `G28` busca el origen, `M109 S200` espera a que la boquilla esté a 200 °C y `G1 X20 Y0 E0.67` va a ese punto en línea recta echando 0,67 mm de filamento. En las diagonales, el algoritmo de **Bresenham** reparte los pasos para que todos los ejes lleguen a la vez.',
    'La boquilla (40 W) y la cama (120 W) gastan mucho más de lo que da un pin: las encienden dos **MOSFET** IRLZ44N desde la fuente de 12 V, con un fusible. Las resistencias de 10 kΩ las mantienen apagadas mientras el Arduino arranca.',
    'En el simulador el calor de la boquilla lo imita un circuito RC (`R3` y `C1`), para ver cómo sube sola; en una impresora real ahí va otro termistor, como el de la cama. La temperatura de la cama la cambias tú con el mando de `TH1`.',
    '**Seguridad:** si un calefactor está encendido 10 s y su temperatura no sube, el programa lo para todo. Sin esa **protección térmica**, un termistor suelto puede provocar un incendio. Si construyes una impresora, usa una fuente certificada, no la dejes sola y carga un firmware probado, como Marlin.',
  ],
  steps: [
    LABELS_STEP,
    'Pulsa **Iniciar simulación** (análisis *Tiempo real*) y abre el monitor serie.',
    'Mientras cada eje busca su origen, mantén pulsado su final de carrera (`FIN_X`, `FIN_Y`, `FIN_Z`). Si no lo pulsas, el eje se para al acabar el recorrido y sigue.',
    'Espera a que la boquilla llegue a 200 °C y mira girar los motores: X e Y dibujan un cuadrado y su diagonal, y Z sube 0,2 mm en cada capa.',
    'Al terminar, escribe G-code en el monitor serie: `G1 X50 Y50 F3000`, `M104 S180` o `M114` (con salto de línea).',
    'Baja `TH1` a 25 °C, escribe `M140 S60` y espera 10 s: salta la protección térmica.',
  ],
  expected: 'La impresora calienta a **200 °C**, imprime **3 capas** de 20 × 20 mm en unos 20 s y termina con `Pieza terminada` y los motores sueltos.',
  variations: [
    { text: 'Cambia el cuadrado de `PIEZA` por un triángulo: basta con tres líneas `G1` por capa.' },
    { text: 'Pasa MS1, MS2 y MS3 de los drivers de `GND` a `5V` (1/16 de paso) y multiplica `PASOS_MM` por 16: el movimiento es más fino y más lento.' },
    { text: 'Sustituye el control todo/nada de la boquilla por el PID de la práctica **Control PID de temperatura**.' },
  ],
  code: { language: 'arduino-cpp', text: impresoraIno },
  project: practiceProject('impresora-3d', 'Impresora 3D', {
    kind: 'arduino',
    circuit: impresoraCircuit(),
    simulation: REALTIME,
    code: [arduinoProgram(UNO_ID, 'Impresora 3D', impresoraIno, impresoraHex)],
  }),
  checks: [
    {
      kind: 'arduino',
      label: 'Calienta, imprime las tres capas y da su posición',
      steps: [
        { press: 'fx', closed: true },
        { press: 'fy', closed: true },
        { press: 'fz', closed: true },
        { run: 17 },
        { expectSerial: 'Origen de X: final de carrera' },
        { expectSerial: 'Capa 3 de 3' },
        { expectSerial: 'Pieza terminada' },
        { expectSerial: 'X:20.00 Y:20.00 Z:10.00' },
        { expectPin: 'D8', level: 'high' },
      ],
    },
    {
      kind: 'arduino',
      label: 'La protección térmica para la máquina si la cama no calienta',
      steps: [{ sensor: 'th1', value: 25 }, { run: 11.5 }, { expectSerial: 'Error: la cama no calienta' }, { expectPin: 'A3', level: 'low' }, { expectPin: 'D8', level: 'high' }],
    },
  ],
};

export const MAQUINAS: readonly PracticeProject[] = [respirador, impresora];
