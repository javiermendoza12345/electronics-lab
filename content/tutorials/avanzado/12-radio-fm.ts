import { CircuitBuilder, tutorialProject, withProps, type Tutorial } from '@elab/academy';
import { between } from '../shared';

/** Bobina y trimmer del circuito sintonizado. */
const L = 1e-6;
const C_MIN = 150e-12;
const C_MAX = 250e-12;
const positionFor = (c: number): number => Math.round(((c - C_MIN) / (C_MAX - C_MIN)) * 1000) / 10;
const tuning = (f: number): number => 1 / ((2 * Math.PI * f) ** 2 * L);

const CARRIER = 10.7e6;
/**
 * Detector de pendiente: el circuito resuena unos 130 kHz por encima de la portadora,
 * así que la emisora cae en el flanco de la curva y cada cambio de frecuencia se convierte
 * en un cambio de amplitud.
 */
const SLOPE = 10.83e6;

/** Volumen inicial del potenciómetro (%). */
const VOLUME = 80;

const circuit = new CircuitBuilder()
  .add('ant1', 'power.fm-antenna', 0, 2, { carrier1: CARRIER, audio1: 5000, deviation: 75_000, resistance: 4700 })
  .add('l1', 'passive.inductor', 8, 2, { inductance: L }, { rotation: 90 })
  .add('cv1', 'passive.capacitor-variable', 22, 2, { minCapacitance: C_MIN, maxCapacitance: C_MAX, position: positionFor(tuning(SLOPE)) }, { rotation: 90 })
  .add('d1', 'semiconductor.diode', 28, 2, { model: '1N34A' })
  .add('c1', 'passive.capacitor', 38, 2, { capacitance: 220e-12 }, { rotation: 90 })
  // Volumen: el potenciómetro es la carga del detector y su cursor lleva el audio al
  // amplificador (pin 2 arriba, en el detector; pin 1 abajo, en masa).
  .add('rv1', 'passive.potentiometer', 50, 8, { resistance: 22_000, position: VOLUME }, { rotation: 90, flipped: true })
  // Tensiones iniciales del punto de trabajo: la simulación arranca ya polarizada.
  .add('c2', 'passive.capacitor', 54, 2, { capacitance: 100e-9, initialVoltage: -0.8 })
  .add('q1', 'semiconductor.npn', 66, 2, { model: '2N3904' })
  .add('r2', 'passive.resistor', 63, -10, { resistance: 100_000 }, { rotation: 90 })
  .add('r3', 'passive.resistor', 63, 6, { resistance: 15_000 }, { rotation: 90 })
  .add('r4', 'passive.resistor', 70, 6, { resistance: 220 }, { rotation: 90 })
  .add('aur1', 'actuator.earphone', 70, -10, { resistance: 2000 }, { rotation: 90 })
  .add('c3', 'passive.capacitor', 80, -10, { capacitance: 10e-9, initialVoltage: 4 }, { rotation: 90 })
  .add('b1', 'power.dc-voltage', 88, -10, { voltage: 9 })
  .add('gnd1', 'power.ground', 50, 12)
  .add('gnd2', 'power.ground', 70, 14)
  .add('gnd3', 'power.ground', 88, -2)
  // Circuito sintonizado y detector de pendiente.
  .chain('ant1.ANT', 'l1.1', 'cv1.1', 'd1.A')
  .chain('d1.K', 'c1.1', 'rv1.2')
  .wire('rv1.W', 'c2.1', [{ x: 54, y: 5 }])
  .chain('ant1.GND', 'l1.2', 'cv1.2', 'c1.2', 'rv1.1', 'gnd1.G')
  // Amplificador en emisor común con el auricular como carga (igual que en la radio de AM).
  .wire('c2.2', 'q1.B')
  .wire('r2.2', 'q1.B', [{ x: 63, y: 2 }])
  .wire('r3.1', 'q1.B', [{ x: 63, y: 2 }])
  .wire('q1.E', 'r4.1')
  .wire('r3.2', 'r4.2')
  .wire('r4.2', 'gnd2.G')
  .wire('q1.C', 'aur1.2')
  .chain('r2.1', 'aur1.1', 'c3.1', 'b1.+')
  .wire('c3.2', 'aur1.2')
  .wire('b1.-', 'gnd3.G')
  .build();

export const radioFm: Tutorial = {
  id: 'radio-fm',
  level: 'avanzado',
  order: 12,
  title: 'Radio de FM',
  summary: 'Un receptor de FM didáctico a 10,7 MHz con detector de pendiente y amplificador con transistor.',
  objective:
    'Entender cómo se recupera el audio de una emisora de **FM**, cuya amplitud no cambia: un circuito **LC** sintonizado un poco por encima de la portadora convierte las variaciones de **frecuencia** en variaciones de **amplitud** (detector de pendiente), y un diodo y un transistor hacen el resto, como en la radio de AM.',
  materials: [
    'Antena con una emisora de FM (10,7 MHz, tono de 5 kHz, desviación de 75 kHz)',
    'Bobina de 1 µH',
    'Condensador variable (trimmer) de 150 a 250 pF',
    'Diodo de germanio 1N34A',
    'Condensadores de 220 pF, 100 nF y 10 nF',
    'Potenciómetro de 22 kΩ (volumen)',
    'Resistencias de 100 kΩ, 15 kΩ y 220 Ω',
    'Transistor 2N3904',
    'Auricular de 2 kΩ',
    'Pila de 9 V',
  ],
  components: [
    { name: 'Antena de FM', description: 'La FM comercial va de 88 a 108 MHz; aquí la emisora está en 10,7 MHz (la frecuencia intermedia de los receptores reales) para que la simulación sea rápida. Su frecuencia oscila ±75 kHz al ritmo del tono de 5 kHz y su amplitud es constante.' },
    { name: 'Bobina y trimmer', description: 'Resuenan a unos 10,83 MHz, no a 10,7 MHz: la emisora queda en el **flanco** de la curva de resonancia. Cuando la frecuencia sube, la tensión del circuito sube; cuando baja, baja.' },
    { name: 'Diodo 1N34A, 220 pF y potenciómetro de 22 kΩ', description: 'Detector de envolvente, igual que en AM, pero más rápido (4,8 µs): sigue un audio de 5 kHz y elimina la portadora de 10,7 MHz. El cursor del potenciómetro (RV1) es el **volumen**.' },
    { name: 'Transistor 2N3904 y auricular', description: 'El mismo amplificador en emisor común de la radio de AM; la lectura de AUR1 es el audio.' },
  ],
  steps: [
    'Calcula la resonancia con el trimmer al 66 % (216 pF): `f = 1 / (2π·√(1 µH · 216 pF)) ≈ 10,83 MHz`, 130 kHz por encima de la emisora.',
    'Simula el **Transitorio** (0,5 ms con un paso de 3 ns: unos 30 puntos por ciclo de 10,7 MHz).',
    'Mira **AUR1**: una onda de **5 kHz** (un periodo cada 0,2 ms) de unos 0,65 V de pico.',
    'Gira el mando del trimmer (junto a CV1, arrastrándolo o con la rueda) al **70 %** (220 pF, resonancia en 10,7 MHz): la simulación se repite sola y el tono casi desaparece, porque en la cima de la curva la amplitud apenas cambia con la frecuencia.',
    'Vuelve al 66 % y sube la **desviación** de la antena a 150 kHz: el tono se hace más fuerte, porque en FM el volumen va en la desviación, no en la amplitud.',
  ],
  expected: 'Con el trimmer al 66 % el auricular recibe el tono de 5 kHz de la emisora (unos 0,65 V de pico alrededor de 4 V); sintonizado justo en 10,7 MHz, el tono casi desaparece.',
  commonErrors: [
    { error: 'Paso de simulación demasiado grande.', fix: 'La portadora es de 10,7 MHz (periodo de 93 ns): con un paso de 25 ns, como en AM, la señal se deforma. Usa unos 3 ns.' },
    { error: 'Sintonizar justo en la frecuencia de la emisora.', fix: 'Un detector de pendiente necesita la emisora en el flanco de la curva, no en su cima: desintoniza un poco hacia arriba (o hacia abajo).' },
    { error: 'Filtro del detector demasiado lento.', fix: 'Con 3,3 nF y 22 kΩ, como en AM (73 µs), el audio de 5 kHz se atenúa mucho. Aquí basta con 220 pF.' },
  ],
  project: tutorialProject({ id: 'tut-radio-fm', name: 'Tutorial: radio de FM', kind: 'analog', circuit, simulation: { analysis: 'tran', tran: { step: 3e-9, stop: 5e-4 } } }),
  // Tono de 5 kHz (periodo de 0,2 ms): alto a 0,4 ms y bajo a 0,5 ms. En el flanco de
  // abajo de la curva la fase se invierte; en la cima, el tono casi desaparece.
  checks: [
    { kind: 'reading', label: 'A 0,4 ms el tono de 5 kHz está en su máximo', component: 'aur1', at: 4e-4, range: between(4.1, 4.6) },
    { kind: 'reading', label: 'A 0,5 ms está en su mínimo', component: 'aur1', at: 5e-4, range: between(3.2, 3.7) },
  ],
  exercises: [
    {
      id: 'flanco-inferior',
      prompt: 'Usa el otro flanco de la curva: pon la resonancia por debajo de la emisora, hacia 10,63 MHz. ¿Qué le pasa al tono?',
      hint: 'C = 1 / ((2π · 10,63 MHz)² · 1 µH) ≈ 224 pF, el trimmer al 74 %. El tono se oye igual, pero con la fase invertida: ahora sube la tensión cuando la frecuencia baja.',
      checks: [
        { kind: 'reading', label: 'A 0,4 ms el tono está ahora en su mínimo', component: 'aur1', at: 4e-4, range: between(3.1, 3.6) },
        { kind: 'reading', label: 'A 0,5 ms está en su máximo', component: 'aur1', at: 5e-4, range: between(4.0, 4.5) },
      ],
      solve: (p) => withProps(p, 'cv1', { position: 74 }),
    },
  ],
  quiz: [
    {
      question: '¿Qué lleva el sonido en una emisora de FM?',
      options: ['La amplitud de la portadora', 'La frecuencia de la portadora', 'La fase de la pila'],
      answer: 1,
      explanation: 'En FM la amplitud es constante y la frecuencia instantánea sigue al audio.',
    },
    {
      question: '¿Por qué el circuito LC del detector de pendiente no se sintoniza justo en la portadora?',
      options: ['Para que la emisora quede en el flanco de la curva y la frecuencia se convierta en amplitud', 'Para gastar menos pila', 'Porque la bobina no lo permite'],
      answer: 0,
      explanation: 'En la cima de la curva la respuesta casi no cambia con la frecuencia; en el flanco, sí.',
    },
    {
      question: 'Si se duplica la desviación de frecuencia, el tono en el auricular…',
      options: ['se oye más fuerte', 'cambia de tono', 'desaparece'],
      answer: 0,
      explanation: 'El tono depende del ritmo de la variación (5 kHz); su volumen, de cuánto varía la frecuencia.',
    },
  ],
};
