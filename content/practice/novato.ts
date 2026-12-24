import { CircuitBuilder, withProps } from '@elab/academy';
import { around, between } from '../tutorials/shared';
import { DOWN, UP, practiceProject } from './helpers';
import { focoApagador } from './instalaciones';
import type { PracticeProject } from './model';

// ───────────────────────── 1. LED con resistencia ─────────────────────────

const ledResistencia: PracticeProject = {
  id: 'led-con-resistencia',
  level: 'novato',
  title: 'LED con resistencia',
  summary: 'El primer circuito de todos: una pila, una resistencia que limita la corriente y un LED.',
  concepts: ['Ley de Ohm', 'LED', 'Corriente'],
  explanation: [
    'Un LED no limita su propia corriente: si se conecta directo a la pila, la corriente sube hasta quemarlo. La **resistencia en serie** fija la corriente.',
    'El LED rojo se queda con unos 1,9 V. El resto de la tensión cae en la resistencia, así que `I = (5 V − 1,9 V) / 330 Ω ≈ 9,4 mA`, un valor seguro (los LED aguantan unos 20 mA).',
  ],
  steps: ['Abre el circuito y simula el **Punto de operación**.', 'Mira el amperímetro: marca la corriente que atraviesa el LED.', 'Pasa el ratón por los cables para ver la tensión de cada punto.'],
  expected: 'El LED se enciende con unos **9 mA**.',
  variations: [
    {
      text: 'Cambia `R1` a 1 kΩ: el LED brilla menos y la corriente baja a unos 3 mA.',
      apply: (p) => withProps(p, 'r1', { resistance: 1000 }),
      checks: [{ kind: 'reading', label: 'Con 1 kΩ circulan unos 3 mA', component: 'am1', range: between(2.6e-3, 3.4e-3) }],
    },
    { text: 'Prueba con un LED azul: necesita más tensión (unos 3 V) y con la misma resistencia conduce menos.' },
  ],
  project: practiceProject('led-con-resistencia', 'LED con resistencia', {
    kind: 'analog',
    circuit: new CircuitBuilder()
      .add('v1', 'power.dc-voltage', 0, 0, { voltage: 5 })
      .add('r1', 'passive.resistor', 4, 0, { resistance: 330 })
      .add('am1', 'instrument.ammeter', 14, 0)
      .add('led1', 'semiconductor.led', 24, 0, { color: 'rojo' }, DOWN)
      .add('gnd', 'power.ground', 0, 9)
      .chain('v1.+', 'r1.1')
      .chain('r1.2', 'am1.+')
      .chain('am1.-', 'led1.A')
      .chain('led1.K', 'v1.-', 'gnd.G')
      .build(),
  }),
  checks: [
    { kind: 'led', label: 'El LED está encendido', component: 'led1', lit: true },
    { kind: 'reading', label: 'Circulan unos 9 mA', component: 'am1', range: between(8.5e-3, 10.5e-3) },
  ],
};

// ───────────────────────── 2. Divisor con potenciómetro ─────────────────────────

const divisor: PracticeProject = {
  id: 'divisor-de-voltaje',
  level: 'novato',
  title: 'Divisor de voltaje con potenciómetro',
  summary: 'Un potenciómetro reparte la tensión de la pila: girándolo obtienes cualquier valor entre 0 y 9 V.',
  concepts: ['Divisor de tensión', 'Potenciómetro'],
  explanation: [
    'Un potenciómetro es una resistencia con un cursor (`W`) que se desliza sobre ella. Entre el cursor y cada extremo quedan dos resistencias en serie que suman siempre 10 kΩ.',
    'La tensión del cursor es la de la pila multiplicada por la fracción de resistencia que queda por debajo: `Vout = 9 V · R_abajo / (R_arriba + R_abajo)`. Al 50 % da la mitad, 4,5 V.',
    'Así funcionan el mando de volumen de una radio o la entrada analógica de un joystick.',
  ],
  steps: ['Simula el **Punto de operación** y lee el voltímetro.', 'Gira el mando del potenciómetro sobre el lienzo (o cambia su **posición** en Propiedades) y vuelve a simular.'],
  expected: 'Con el cursor al 50 % el voltímetro marca **4,5 V**.',
  variations: [
    {
      text: 'Pon el cursor al 80 %: la tensión cambia de forma proporcional.',
      apply: (p) => withProps(p, 'rv1', { position: 80 }),
      checks: [{ kind: 'reading', label: 'Al 80 % la salida cambia proporcionalmente', component: 'vm1', range: between(1.7, 1.9) }],
    },
    { text: 'Conecta una resistencia de 1 kΩ entre el cursor y tierra: la tensión baja porque la carga «roba» corriente al divisor.' },
  ],
  project: practiceProject('divisor-de-voltaje', 'Divisor de voltaje', {
    kind: 'analog',
    circuit: new CircuitBuilder()
      .add('v1', 'power.dc-voltage', 0, 0, { voltage: 9 })
      .add('rv1', 'passive.potentiometer', 8, 0, { resistance: 10_000, position: 50 }, DOWN)
      .add('vm1', 'instrument.voltmeter', 14, 3, {}, DOWN)
      .add('gnd', 'power.ground', 0, 11)
      .chain('v1.+', 'rv1.1')
      .wire('rv1.W', 'vm1.+')
      .wire('vm1.-', 'rv1.2')
      .chain('rv1.2', 'v1.-')
      .wire('v1.-', 'gnd.G')
      .build(),
  }),
  checks: [{ kind: 'reading', label: 'El cursor al 50 % da 4,5 V', component: 'vm1', range: around(4.5, 1) }],
};

// ───────────────────────── 3. Serie y paralelo ─────────────────────────

const RP = (2000 * 3000) / 5000;
const I_TOTAL = 12 / (1000 + RP);

const seriePararelo: PracticeProject = {
  id: 'serie-y-paralelo',
  level: 'novato',
  title: 'Resistencias en serie y en paralelo',
  summary: 'Una resistencia en serie con dos en paralelo: calcula la resistencia equivalente y compruébala.',
  concepts: ['Serie', 'Paralelo', 'Resistencia equivalente'],
  explanation: [
    'En **paralelo**, R2 (2 kΩ) y R3 (3 kΩ) equivalen a `2·3 / (2+3) = 1,2 kΩ`: siempre menos que la menor de las dos.',
    'En **serie**, las resistencias se suman: `1 kΩ + 1,2 kΩ = 2,2 kΩ`. La corriente total es `12 V / 2,2 kΩ ≈ 5,45 mA`.',
    'La tensión se reparte en proporción a cada resistencia: 5,45 V en R1 y 6,55 V en el paralelo.',
  ],
  steps: ['Calcula a mano la corriente y las dos tensiones.', 'Simula el **Punto de operación** y compara con los tres instrumentos.'],
  expected: 'Circulan **5,45 mA**; R1 tiene **5,45 V** y el paralelo **6,55 V**.',
  variations: [
    {
      text: 'Haz R3 igual a R2 (2 kΩ): el paralelo pasa a valer 1 kΩ y la corriente sube a 6 mA.',
      apply: (p) => withProps(p, 'r3', { resistance: 2000 }),
      checks: [{ kind: 'reading', label: 'Con R3 = 2 kΩ circulan 6 mA', component: 'am1', range: around(6e-3, 1) }],
    },
  ],
  project: practiceProject('serie-y-paralelo', 'Serie y paralelo', {
    kind: 'analog',
    circuit: new CircuitBuilder()
      .add('v1', 'power.dc-voltage', 0, 0, { voltage: 12 })
      .add('r1', 'passive.resistor', 4, 0, { resistance: 1000 })
      .add('vm1', 'instrument.voltmeter', 4, -4)
      .add('am1', 'instrument.ammeter', 12, 0)
      .add('r2', 'passive.resistor', 22, 0, { resistance: 2000 }, DOWN)
      .add('r3', 'passive.resistor', 28, 0, { resistance: 3000 }, DOWN)
      .add('vm2', 'instrument.voltmeter', 34, 0, {}, DOWN)
      .add('gnd', 'power.ground', 0, 9)
      .chain('v1.+', 'r1.1')
      .chain('r1.2', 'am1.+')
      .chain('am1.-', 'r2.1', 'r3.1', 'vm2.+')
      .chain('vm2.-', 'r3.2', 'r2.2', 'v1.-', 'gnd.G')
      .wire('vm1.+', 'r1.1')
      .wire('vm1.-', 'r1.2')
      .build(),
  }),
  checks: [
    { kind: 'reading', label: 'I = 12 V / 2,2 kΩ ≈ 5,45 mA', component: 'am1', range: around(I_TOTAL, 1) },
    { kind: 'reading', label: 'R1 tiene 5,45 V', component: 'vm1', range: around(I_TOTAL * 1000, 1) },
    { kind: 'reading', label: 'El paralelo tiene 6,55 V', component: 'vm2', range: around(I_TOTAL * RP, 1) },
  ],
};

// ───────────────────────── 4. Carga y descarga RC ─────────────────────────

const rc: PracticeProject = {
  id: 'carga-y-descarga-rc',
  level: 'novato',
  title: 'Carga y descarga de un condensador',
  summary: 'Dos circuitos RC a la vez: uno se carga desde 0 V y el otro se descarga desde 5 V. τ = R · C = 1 s.',
  concepts: ['Condensador', 'Constante de tiempo', 'Transitorio'],
  explanation: [
    'Un condensador no cambia de tensión de golpe: se carga a través de la resistencia siguiendo una curva exponencial. La rapidez la fija la **constante de tiempo** `τ = R · C = 10 kΩ · 100 µF = 1 s`.',
    'Al cabo de un τ, el que se carga llega al 63 % (3,16 V) y el que se descarga baja al 37 % (1,84 V). En 5 τ los dos han terminado.',
    'El condensador de la derecha empieza cargado a 5 V (propiedad *Tensión inicial*) y se vacía a través de R2.',
  ],
  steps: ['El análisis ya está en **Transitorio** (5 s).', 'Simula y mira las dos curvas de los voltímetros.', 'Busca el instante t = 1 s en la gráfica.'],
  expected: 'A t = 1 s, C1 tiene **3,16 V** y C2 **1,84 V**; a los 5 s, C1 está casi a 5 V y C2 casi a 0 V.',
  variations: [
    {
      text: 'Cambia R1 a 4,7 kΩ: τ baja a 0,47 s y C1 se carga más del doble de rápido.',
      apply: (p) => withProps(p, 'r1', { resistance: 4700 }),
      checks: [{ kind: 'reading', label: 'Con 4,7 kΩ, C1 pasa de 4,2 V en 1 s', component: 'vm1', at: 1, range: between(4.3, 4.7) }],
    },
  ],
  project: practiceProject('carga-y-descarga-rc', 'Carga y descarga RC', {
    kind: 'analog',
    circuit: new CircuitBuilder()
      .add('v1', 'power.dc-voltage', 0, 0, { voltage: 5 })
      .add('r1', 'passive.resistor', 4, 0, { resistance: 10_000 })
      .add('c1', 'passive.capacitor-electrolytic', 14, 0, { capacitance: 100e-6, initialVoltage: 0 }, DOWN)
      .add('vm1', 'instrument.voltmeter', 18, 0, {}, DOWN)
      .add('gnd', 'power.ground', 0, 9)
      .add('c2', 'passive.capacitor-electrolytic', 30, 0, { capacitance: 100e-6, initialVoltage: 5 }, DOWN)
      .add('r2', 'passive.resistor', 36, 0, { resistance: 10_000 }, DOWN)
      .add('vm2', 'instrument.voltmeter', 40, 0, {}, DOWN)
      .add('gnd2', 'power.ground', 30, 9)
      .chain('v1.+', 'r1.1')
      .chain('r1.2', 'c1.+', 'vm1.+')
      .chain('vm1.-', 'c1.-', 'v1.-', 'gnd.G')
      .chain('c2.+', 'r2.1', 'vm2.+')
      .chain('vm2.-', 'r2.2', 'c2.-', 'gnd2.G')
      .build(),
    simulation: { analysis: 'tran', tran: { step: 0.01, stop: 5 } },
  }),
  checks: [
    { kind: 'reading', label: 'C1 llega al 63 % en un τ', component: 'vm1', at: 1, range: around(5 * (1 - Math.exp(-1)), 3) },
    { kind: 'reading', label: 'C2 baja al 37 % en un τ', component: 'vm2', at: 1, range: around(5 * Math.exp(-1), 3) },
    { kind: 'reading', label: 'C1 está casi cargado a los 5 s', component: 'vm1', at: 5, range: between(4.9, 5) },
  ],
};

// ───────────────────────── 5. Kirchhoff con dos fuentes ─────────────────────────

// Nudo A: (12 − Va)/1k + (5 − Va)/2k = Va/1k  →  Va = 5,8 V.
const VA = 14.5 / 2.5;

const kirchhoff: PracticeProject = {
  id: 'kirchhoff-dos-fuentes',
  level: 'novato',
  title: 'Leyes de Kirchhoff con dos fuentes',
  summary: 'Dos pilas empujan corriente hacia el mismo nudo: resuélvelo con la ley de las corrientes.',
  concepts: ['Kirchhoff', 'Nudos', 'Varias fuentes'],
  explanation: [
    '**Ley de las corrientes**: lo que entra en un nudo es igual a lo que sale. En el nudo A: `(12 − Va)/1 kΩ + (5 − Va)/2 kΩ = Va/1 kΩ`.',
    'Despejando, `Va = 5,8 V`. La pila de 12 V da 6,2 mA; por R3 bajan 5,8 mA a tierra y los 0,4 mA que sobran entran en la pila de 5 V (**se está cargando**).',
    '**Ley de las tensiones**: en cualquier lazo cerrado, las subidas y bajadas de tensión suman cero.',
  ],
  steps: ['Plantea la ecuación del nudo A y despeja Va.', 'Simula el **Punto de operación** y compara con el voltímetro y los dos amperímetros.'],
  expected: 'El nudo A está a **5,8 V**, AM1 marca **6,2 mA** y AM2 **0,4 mA** hacia la pila de 5 V.',
  variations: [
    {
      text: 'Sube V2 a 9 V: ahora las dos pilas aportan corriente al nudo.',
      apply: (p) => withProps(p, 'v2', { voltage: 9 }),
      checks: [{ kind: 'reading', label: 'Con V2 = 9 V el nudo sube a 6,6 V', component: 'vm1', range: around(16.5 / 2.5, 1) }],
    },
  ],
  project: practiceProject('kirchhoff-dos-fuentes', 'Kirchhoff con dos fuentes', {
    kind: 'analog',
    circuit: new CircuitBuilder()
      .add('v1', 'power.dc-voltage', 0, 0, { voltage: 12 })
      .add('am1', 'instrument.ammeter', 4, 0)
      .add('r1', 'passive.resistor', 12, 0, { resistance: 1000 })
      .add('r3', 'passive.resistor', 20, 0, { resistance: 1000 }, DOWN)
      .add('vm1', 'instrument.voltmeter', 24, 0, {}, DOWN)
      .add('r2', 'passive.resistor', 28, 0, { resistance: 2000 })
      .add('am2', 'instrument.ammeter', 36, 0)
      .add('v2', 'power.dc-voltage', 46, 0, { voltage: 5 })
      .add('gnd', 'power.ground', 0, 9)
      .chain('v1.+', 'am1.+')
      .chain('am1.-', 'r1.1')
      .chain('r1.2', 'r3.1', 'vm1.+', 'r2.1')
      .chain('r2.2', 'am2.+')
      .chain('am2.-', 'v2.+')
      .chain('v2.-', 'vm1.-', 'r3.2', 'v1.-', 'gnd.G')
      .build(),
  }),
  checks: [
    { kind: 'reading', label: 'Va = 5,8 V', component: 'vm1', range: around(VA, 1) },
    { kind: 'reading', label: 'V1 aporta 6,2 mA', component: 'am1', range: around((12 - VA) / 1000, 1) },
    { kind: 'reading', label: 'Entran 0,4 mA en la pila de 5 V', component: 'am2', range: around((VA - 5) / 2000, 2) },
  ],
};

// ───────────────────────── 6. Pila, interruptor y LED ─────────────────────────

const interruptorLed: PracticeProject = {
  id: 'pila-interruptor-led',
  level: 'novato',
  title: 'LED con interruptor y pila',
  summary: 'Una pila de 9 V, un interruptor, una resistencia y un LED verde: el circuito de una linterna.',
  concepts: ['Circuito cerrado', 'Interruptor', 'LED'],
  explanation: [
    'La corriente solo circula si el camino está **cerrado**. El interruptor abre o cierra ese camino.',
    'Con 9 V, un LED verde (unos 2,1 V) y 680 Ω, circulan `(9 − 2,1) / 680 ≈ 10 mA`.',
  ],
  steps: ['Simula con el interruptor cerrado: el LED se enciende.', 'Haz clic en el botón ON/OFF junto a `S1` y vuelve a simular.'],
  expected: 'Con `S1` cerrado el LED se enciende con unos **10 mA**; abierto, se apaga.',
  variations: [
    {
      text: 'Abre el interruptor: no circula corriente y el LED se apaga.',
      apply: (p) => withProps(p, 's1', { closed: false }),
      checks: [{ kind: 'led', label: 'Con S1 abierto el LED está apagado', component: 'led1', lit: false }],
    },
  ],
  project: practiceProject('pila-interruptor-led', 'LED con interruptor', {
    kind: 'analog',
    circuit: new CircuitBuilder()
      .add('v1', 'power.dc-voltage', 0, 0, { voltage: 9 })
      .add('s1', 'electromechanical.switch-spst', 4, 0, { closed: true })
      .add('r1', 'passive.resistor', 14, 0, { resistance: 680 })
      .add('am1', 'instrument.ammeter', 24, 0)
      .add('led1', 'semiconductor.led', 34, 0, { color: 'verde' }, DOWN)
      .add('gnd', 'power.ground', 0, 9)
      .chain('v1.+', 's1.1')
      .chain('s1.2', 'r1.1')
      .chain('r1.2', 'am1.+')
      .chain('am1.-', 'led1.A')
      .chain('led1.K', 'v1.-', 'gnd.G')
      .build(),
  }),
  checks: [
    { kind: 'led', label: 'El LED está encendido', component: 'led1', lit: true },
    { kind: 'reading', label: 'Circulan unos 10 mA', component: 'am1', range: between(9e-3, 11e-3) },
  ],
};

// ───────────────────────── 7. LDR ─────────────────────────

const ldrVolts = (lux: number): number => {
  const r = 20_000 * (lux / 10) ** -0.7;
  return (5 * 10_000) / (r + 10_000);
};

const ldr: PracticeProject = {
  id: 'ldr-sensor-de-luz',
  level: 'novato',
  title: 'Fotorresistencia (LDR) como sensor de luz',
  summary: 'Un divisor con una LDR convierte la cantidad de luz en una tensión que se puede medir.',
  concepts: ['Sensor', 'LDR', 'Divisor de tensión'],
  explanation: [
    'La resistencia de una **LDR** baja cuando recibe luz: unos 20 kΩ con 10 lx (penumbra) y menos de 1 kΩ a pleno sol.',
    'Con una resistencia fija de 10 kΩ abajo, la tensión del punto medio sube con la luz: `Vout = 5 · 10k / (R_LDR + 10k)`.',
    'Este divisor es la entrada típica de un Arduino (`analogRead`) o de un comparador.',
  ],
  steps: ['Simula con 100 lx (luz de interior).', 'Selecciona la LDR y cambia la iluminación en Propiedades: 10 lx, 1000 lx…', 'Anota la tensión en cada caso.'],
  expected: `Con 100 lx la LDR vale unos 4 kΩ y la salida es de **${ldrVolts(100).toFixed(2).replace('.', ',')} V**.`,
  variations: [
    {
      text: 'Oscurece la habitación a 10 lx: la tensión baja.',
      apply: (p) => withProps(p, 'ldr1', { lux: 10 }),
      checks: [{ kind: 'reading', label: 'Con 10 lx baja a 1,67 V', component: 'vm1', range: around(ldrVolts(10), 2) }],
    },
    {
      text: 'Ilumina con 1000 lx: la tensión se acerca a 5 V.',
      apply: (p) => withProps(p, 'ldr1', { lux: 1000 }),
      checks: [{ kind: 'reading', label: 'Con 1000 lx sube a 4,6 V', component: 'vm1', range: around(ldrVolts(1000), 2) }],
    },
  ],
  project: practiceProject('ldr-sensor-de-luz', 'Sensor de luz con LDR', {
    kind: 'analog',
    circuit: new CircuitBuilder()
      .add('v1', 'power.dc-voltage', 0, 0, { voltage: 5 })
      .add('ldr1', 'sensor.ldr', 8, 0, { lux: 100 }, DOWN)
      .add('r1', 'passive.resistor', 8, 8, { resistance: 10_000 }, DOWN)
      .add('vm1', 'instrument.voltmeter', 13, 8, {}, DOWN)
      .add('gnd', 'power.ground', 8, 16)
      .chain('v1.+', 'ldr1.1')
      .chain('ldr1.2', 'r1.1', 'vm1.+')
      .chain('vm1.-', 'r1.2', 'gnd.G')
      .wire('v1.-', 'r1.2', [{ x: 0, y: 14 }])
      .build(),
  }),
  checks: [{ kind: 'reading', label: 'Con 100 lx la salida es de 3,57 V', component: 'vm1', range: around(ldrVolts(100), 2) }],
};

// ───────────────────────── 8. Puente de Wheatstone ─────────────────────────

const wheatstone: PracticeProject = {
  id: 'puente-de-wheatstone',
  level: 'novato',
  title: 'Puente de Wheatstone',
  summary: 'Dos divisores enfrentados: cuando el puente está equilibrado, el voltímetro del centro marca 0 V.',
  concepts: ['Puente', 'Medida de resistencias', 'Divisor de tensión'],
  explanation: [
    'El puente son dos divisores de tensión en paralelo. El voltímetro mide la **diferencia** entre sus puntos medios.',
    'Está equilibrado (0 V) cuando `R1 / R3 = R2 / Rx`. Así se mide una resistencia desconocida con mucha precisión, y así funcionan las básculas con galgas extensiométricas.',
    'Con Rx = 1,2 kΩ el lado derecho queda a 5,45 V y el izquierdo a 5 V: el voltímetro marca −0,45 V.',
  ],
  steps: ['Simula el **Punto de operación**: el puente no está equilibrado.', 'Cambia Rx hasta que el voltímetro marque 0 V.'],
  expected: 'Con Rx = 1,2 kΩ el voltímetro marca **−0,45 V**; con Rx = 1 kΩ marca 0 V.',
  variations: [
    {
      text: 'Pon Rx a 1 kΩ: el puente se equilibra.',
      apply: (p) => withProps(p, 'rx', { resistance: 1000 }),
      checks: [{ kind: 'reading', label: 'Equilibrado: 0 V', component: 'vm1', range: between(-1e-3, 1e-3) }],
    },
  ],
  project: practiceProject('puente-de-wheatstone', 'Puente de Wheatstone', {
    kind: 'analog',
    circuit: new CircuitBuilder()
      .add('v1', 'power.dc-voltage', 0, 0, { voltage: 10 })
      .add('r1', 'passive.resistor', 8, 0, { resistance: 1000 }, DOWN)
      .add('r3', 'passive.resistor', 8, 8, { resistance: 1000 }, DOWN)
      .add('r2', 'passive.resistor', 20, 0, { resistance: 1000 }, DOWN)
      .add('rx', 'passive.resistor', 20, 8, { resistance: 1200 }, { ...DOWN, ref: 'RX' })
      .add('vm1', 'instrument.voltmeter', 11, 6)
      .add('gnd', 'power.ground', 8, 16)
      .chain('v1.+', 'r1.1', 'r2.1')
      .chain('r3.1', 'r1.2', 'vm1.+')
      .chain('vm1.-', 'r2.2', 'rx.1')
      .wire('v1.-', 'r3.2', [{ x: 0, y: 14 }])
      .chain('r3.2', 'rx.2')
      .wire('r3.2', 'gnd.G')
      .build(),
  }),
  checks: [{ kind: 'reading', label: 'Desequilibrio de −0,45 V', component: 'vm1', range: around(5 - 10 * (1200 / 2200), 1) }],
};

// ───────────────────────── 9. Diodo en directa e inversa ─────────────────────────

const diodo: PracticeProject = {
  id: 'diodo-directa-inversa',
  level: 'novato',
  title: 'Diodo en directa y en inversa',
  summary: 'El mismo diodo dos veces: a la izquierda deja pasar la corriente y a la derecha la bloquea.',
  concepts: ['Diodo', 'Polarización', 'Tensión umbral'],
  explanation: [
    'Un diodo conduce solo de **ánodo a cátodo**. En directa (izquierda) se queda con unos 0,65 V y el resto cae en la resistencia: `(5 − 0,65) / 1 kΩ ≈ 4,3 mA`.',
    'En inversa (derecha) el cátodo está arriba: no circula corriente y toda la tensión de la pila aparece en bornes del diodo.',
    'Es la base de los rectificadores y de la protección contra la polaridad invertida.',
  ],
  steps: ['Simula el **Punto de operación**.', 'Compara los dos amperímetros y los dos voltímetros.'],
  expected: 'En directa circulan unos **4,3 mA** con **0,65 V** en el diodo; en inversa, nada de corriente y **5 V** en el diodo.',
  variations: [{ text: 'Cambia el diodo de la izquierda por un 1N34A (germanio): su tensión umbral es menor, unos 0,3 V.' }],
  project: practiceProject('diodo-directa-inversa', 'Diodo en directa e inversa', {
    kind: 'analog',
    circuit: new CircuitBuilder()
      .add('v1', 'power.dc-voltage', 0, 0, { voltage: 5 })
      .add('am1', 'instrument.ammeter', 4, 0)
      .add('r1', 'passive.resistor', 12, 0, { resistance: 1000 })
      .add('d1', 'semiconductor.diode', 22, 0, { model: '1N4148' }, DOWN)
      .add('vm1', 'instrument.voltmeter', 26, 0, {}, DOWN)
      .add('gnd', 'power.ground', 0, 9)
      .add('v2', 'power.dc-voltage', 36, 0, { voltage: 5 })
      .add('am2', 'instrument.ammeter', 40, 0)
      .add('r2', 'passive.resistor', 48, 0, { resistance: 1000 })
      .add('d2', 'semiconductor.diode', 58, 6, { model: '1N4148' }, UP)
      .add('vm2', 'instrument.voltmeter', 62, 0, {}, DOWN)
      .add('gnd2', 'power.ground', 36, 9)
      .chain('v1.+', 'am1.+')
      .chain('am1.-', 'r1.1')
      .chain('r1.2', 'd1.A', 'vm1.+')
      .chain('vm1.-', 'd1.K', 'v1.-', 'gnd.G')
      .chain('v2.+', 'am2.+')
      .chain('am2.-', 'r2.1')
      .chain('r2.2', 'd2.K', 'vm2.+')
      .chain('vm2.-', 'd2.A', 'v2.-', 'gnd2.G')
      .build(),
  }),
  checks: [
    { kind: 'reading', label: 'En directa circulan unos 4,3 mA', component: 'am1', range: between(4.1e-3, 4.6e-3) },
    { kind: 'reading', label: 'En directa el diodo tiene unos 0,65 V', component: 'vm1', range: between(0.5, 0.8) },
    { kind: 'reading', label: 'En inversa no circula corriente', component: 'am2', range: between(-1e-6, 1e-6) },
    { kind: 'reading', label: 'En inversa el diodo soporta los 5 V', component: 'vm2', range: between(4.99, 5.01) },
  ],
};

export const NOVATO: readonly PracticeProject[] = [ledResistencia, divisor, seriePararelo, rc, kirchhoff, interruptorLed, ldr, wheatstone, diodo, focoApagador];
