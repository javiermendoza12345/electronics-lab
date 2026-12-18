import { CircuitBuilder, tutorialProject, withProps, type Tutorial } from '@elab/academy';
import { between } from '../shared';

/** Bobina y condensador variable del circuito de sintonía. */
const L = 100e-6;
const C_MIN = 10e-12;
const C_MAX = 365e-12;
/** Posición del mando (%) que da una capacidad C. */
const positionFor = (c: number): number => Math.round(((c - C_MIN) / (C_MAX - C_MIN)) * 1000) / 10;
/** Capacidad que sintoniza la frecuencia f con la bobina L. */
const tuning = (f: number): number => 1 / ((2 * Math.PI * f) ** 2 * L);

const STATION_1 = 1e6;
const STATION_2 = 1.5e6;

/** Volumen inicial del potenciómetro (%). */
const VOLUME = 80;

const circuit = new CircuitBuilder()
  .add('ant1', 'power.am-antenna', 0, 2, { carrier1: STATION_1, audio1: 1000, carrier2: STATION_2, audio2: 3000, depth: 50 })
  .add('l1', 'passive.inductor', 8, 2, { inductance: L }, { rotation: 90 })
  .add('cv1', 'passive.capacitor-variable', 22, 2, { minCapacitance: C_MIN, maxCapacitance: C_MAX, position: positionFor(tuning(STATION_1)) }, { rotation: 90 })
  .add('d1', 'semiconductor.diode', 28, 2, { model: '1N34A' })
  .add('c1', 'passive.capacitor', 38, 2, { capacitance: 3.3e-9 }, { rotation: 90 })
  // Volumen: el potenciómetro es la carga del detector y su cursor lleva el audio al
  // amplificador (pin 2 arriba, en el detector; pin 1 abajo, en masa).
  .add('rv1', 'passive.potentiometer', 50, 8, { resistance: 22_000, position: VOLUME }, { rotation: 90, flipped: true })
  // Tensiones iniciales del punto de trabajo: la simulación arranca ya polarizada.
  .add('c2', 'passive.capacitor', 54, 2, { capacitance: 100e-9, initialVoltage: -0.9 })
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
  // Circuito de sintonía y detector.
  .chain('ant1.ANT', 'l1.1', 'cv1.1', 'd1.A')
  .chain('d1.K', 'c1.1', 'rv1.2')
  .wire('rv1.W', 'c2.1', [{ x: 54, y: 5 }])
  .chain('ant1.GND', 'l1.2', 'cv1.2', 'c1.2', 'rv1.1', 'gnd1.G')
  // Amplificador en emisor común con el auricular como carga.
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

export const radioAm: Tutorial = {
  id: 'radio-am',
  level: 'avanzado',
  order: 11,
  title: 'Radio de AM',
  summary: 'Un receptor de AM: circuito LC de sintonía, detector de germanio y amplificador con transistor.',
  objective:
    'Montar un **receptor de AM** y entender sus tres etapas: el circuito **LC** elige la emisora (`f = 1 / (2π·√(L·C))`), el **diodo detector** recupera el audio de la envolvente y el **transistor** lo amplifica para el auricular.',
  materials: [
    'Antena con dos emisoras de AM (1 MHz con un tono de 1 kHz y 1,5 MHz con uno de 3 kHz)',
    'Bobina de 100 µH',
    'Condensador variable de 10 a 365 pF',
    'Diodo de germanio 1N34A',
    'Condensadores de 3,3 nF, 100 nF y 10 nF',
    'Potenciómetro de 22 kΩ (volumen)',
    'Resistencias de 100 kΩ, 15 kΩ y 220 Ω',
    'Transistor 2N3904',
    'Auricular de 2 kΩ',
    'Pila de 9 V',
  ],
  components: [
    { name: 'Antena', description: 'Recibe a la vez todas las emisoras. Cada una es una portadora de radiofrecuencia cuya amplitud sigue al sonido (modulación de amplitud).' },
    { name: 'Bobina y condensador variable', description: 'Forman un circuito resonante: solo deja una tensión grande a la frecuencia `f = 1 / (2π·√(L·C))`. Girar el mando cambia C y, con ella, la emisora.' },
    { name: 'Diodo 1N34A', description: 'De germanio: conduce desde unos 0,2 V, así que detecta señales débiles. Se queda con los semiciclos positivos de la portadora.' },
    { name: 'Condensador de 3,3 nF y potenciómetro de 22 kΩ', description: 'Filtro del detector: siguen la envolvente (el audio, unos kHz) pero no la portadora (1 MHz). El cursor del potenciómetro (RV1) toma una parte del audio: es el **volumen**.' },
    { name: 'Transistor 2N3904', description: 'Amplificador en emisor común: unas 8 veces (2 kΩ / 220 Ω + re). El condensador de 100 nF deja pasar el audio sin alterar su polarización.' },
    { name: 'Auricular', description: 'Su lectura (AUR1) es la tensión que lo mueve: el sonido de la emisora sintonizada. El condensador de 10 nF en paralelo quita lo que queda de portadora.' },
  ],
  steps: [
    'Calcula la capacidad para 1 MHz: `C = 1 / ((2π·f)²·L) ≈ 253 pF`, que es el mando de CV1 al **68,5 %**. Los mandos de CV1 (sintonía) y RV1 (volumen) están dibujados junto a cada pieza: arrástralos arriba o abajo o gíralos con la rueda del ratón.',
    'Simula el **Transitorio** (4 ms con un paso de 25 ns: 40 puntos por ciclo de portadora).',
    'Mira la lectura de **AUR1**: es una onda de **1 kHz** (un periodo cada 1 ms), el tono de la emisora 1.',
    'Gira el mando de CV1 al **29 %** (unos 113 pF, 1,5 MHz): la simulación se repite sola y ahora el tono es de **3 kHz**, la emisora 2.',
    'Baja el volumen (RV1) al 30 %: el tono del auricular baja a menos de la mitad.',
    'Prueba un punto intermedio (por ejemplo 45 %): no hay ninguna emisora y el auricular queda casi en silencio.',
  ],
  expected: 'Con el mando al 68,5 % el auricular recibe el tono de 1 kHz de la emisora 1 (una onda de unos 0,5 V de pico con el volumen al 80 % alrededor de 4 V); al 29 %, el de 3 kHz de la emisora 2.',
  commonErrors: [
    { error: 'Paso de simulación demasiado grande.', fix: 'La portadora es de 1 MHz: con un paso de 1 µs no se ve. Usa unos 25 ns (40 puntos por ciclo).' },
    { error: 'Usar un diodo de silicio (1N4148).', fix: 'Necesita unos 0,6 V para conducir: las señales débiles de la antena no llegan y el auricular queda mudo.' },
    { error: 'Filtro del detector demasiado lento.', fix: 'Si R·C del detector es mucho mayor que el periodo del audio, la tensión no baja a tiempo y el sonido se distorsiona.' },
  ],
  project: tutorialProject({ id: 'tut-radio-am', name: 'Tutorial: radio de AM', kind: 'analog', circuit, simulation: { analysis: 'tran', tran: { step: 25e-9, stop: 4e-3 } } }),
  // Con la emisora 1 (1 kHz) el auricular está alto a 2,25 ms y bajo a 2,75 ms; con la 2
  // (3 kHz), al revés. Lejos de las dos, el auricular apenas se mueve.
  checks: [
    { kind: 'reading', label: 'Emisora 1: a 2,25 ms el tono de 1 kHz está en su máximo', component: 'aur1', at: 2.25e-3, range: between(4.3, 4.8) },
    { kind: 'reading', label: 'Emisora 1: a 2,75 ms está en su mínimo', component: 'aur1', at: 2.75e-3, range: between(3.2, 3.7) },
  ],
  exercises: [
    {
      id: 'emisora-2',
      prompt: 'Sintoniza la emisora 2 (1,5 MHz). ¿Qué capacidad necesitas y dónde queda el mando de CV1?',
      hint: 'C = 1 / ((2π · 1,5 MHz)² · 100 µH) ≈ 113 pF, es decir, (113 − 10) / (365 − 10) ≈ 29 % del recorrido.',
      checks: [
        { kind: 'reading', label: 'Emisora 2: a 2,25 ms el tono de 3 kHz está bajo', component: 'aur1', at: 2.25e-3, range: between(3.4, 3.9) },
        { kind: 'reading', label: 'Emisora 2: a 2,75 ms está alto', component: 'aur1', at: 2.75e-3, range: between(4.1, 4.6) },
      ],
      solve: (p) => withProps(p, 'cv1', { position: positionFor(tuning(STATION_2)) }),
    },
  ],
  quiz: [
    {
      question: '¿Qué frecuencia sintoniza una bobina de 100 µH con un condensador de 253 pF?',
      options: ['100 kHz', '1 MHz', '10 MHz'],
      answer: 1,
      explanation: 'f = 1 / (2π·√(100 µH · 253 pF)) ≈ 1 MHz.',
    },
    {
      question: 'Para sintonizar una emisora de frecuencia más alta, la capacidad del condensador variable debe…',
      options: ['aumentar', 'disminuir', 'no importa'],
      answer: 1,
      explanation: 'f es inversamente proporcional a √C: menos capacidad, más frecuencia.',
    },
    {
      question: '¿Por qué el detector es de germanio y no de silicio?',
      options: ['Aguanta más corriente', 'Conduce con menos tensión (unos 0,2 V)', 'Es más rápido que la luz'],
      answer: 1,
      explanation: 'Las señales de la antena son débiles: un diodo de silicio necesita unos 0,6 V para empezar a conducir.',
    },
  ],
};
