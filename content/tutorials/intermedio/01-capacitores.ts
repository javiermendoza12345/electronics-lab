import { CircuitBuilder, tutorialProject, withProps, type Tutorial } from '@elab/academy';
import { around, between } from '../shared';

const circuit = new CircuitBuilder()
  .add('v1', 'power.dc-voltage', 0, 4, { voltage: 5 })
  .add('r1', 'passive.resistor', 6, 0, { resistance: 10_000 })
  .add('c1', 'passive.capacitor-electrolytic', 16, 2, { capacitance: 100e-6 }, { rotation: 90 })
  .add('vm1', 'instrument.voltmeter', 22, 2, {}, { rotation: 90 })
  .add('gnd', 'power.ground', 0, 12)
  .wire('v1.+', 'r1.1')
  .wire('r1.2', 'c1.+')
  .wire('c1.+', 'vm1.+', [{ x: 16, y: 0 }, { x: 22, y: 0 }])
  .wire('c1.-', 'v1.-', [{ x: 16, y: 10 }])
  .wire('vm1.-', 'c1.-', [{ x: 22, y: 10 }, { x: 16, y: 10 }])
  .wire('v1.-', 'gnd.G')
  .build();

/** v(t) = V · (1 − e^(−t/RC)) */
const charge = (v: number, rc: number, t: number): number => v * (1 - Math.exp(-t / rc));

export const capacitores: Tutorial = {
  id: 'capacitores',
  level: 'intermedio',
  order: 1,
  title: 'Capacitores',
  summary: 'Carga de un condensador a través de una resistencia y la constante de tiempo τ = R · C.',
  objective: 'Observar con el **análisis transitorio** cómo se carga un condensador, y comprobar que al cabo de una **constante de tiempo** `τ = R · C` alcanza el 63 % de la tensión de la fuente.',
  materials: ['Fuente de 5 V', 'Resistencia de 10 kΩ', 'Condensador electrolítico de 100 µF', 'Voltímetro', 'Tierra'],
  components: [
    { name: 'Condensador electrolítico', description: 'Almacena carga. Tiene polaridad: el terminal `+` va hacia la tensión más alta.' },
    { name: 'Resistencia de carga', description: 'Limita la corriente de carga; junto con C fija la rapidez: `τ = 10 kΩ · 100 µF = 1 s`.' },
  ],
  steps: [
    'Abre el circuito y elige el análisis **Transitorio** (ya está configurado hasta 5 s).',
    'Pulsa **Simular** y observa la curva de `VM1`: sube rápido al principio y cada vez más despacio.',
    'Lee el valor en t = 1 s: es el 63 % de 5 V, unos 3,16 V.',
    'A las 5 constantes de tiempo (5 s) el condensador está prácticamente cargado.',
  ],
  expected: 'La tensión del condensador vale unos **3,16 V a 1 s** y casi **5 V a 5 s**.',
  commonErrors: [
    { error: 'Usar el punto de operación.', fix: 'En continua y en régimen permanente el condensador ya está cargado: la carga solo se ve con el análisis transitorio.' },
    { error: 'Polaridad invertida en el electrolítico.', fix: 'El `+` del condensador va hacia la resistencia, no hacia tierra.' },
  ],
  project: tutorialProject({ id: 'tut-capacitores', name: 'Tutorial: capacitores', kind: 'analog', circuit, simulation: { analysis: 'tran', tran: { step: 0.01, stop: 5 } } }),
  checks: [
    { kind: 'reading', label: 'A 1 s (una τ): 63 % de 5 V', component: 'vm1', at: 1, range: around(charge(5, 1, 1), 2) },
    { kind: 'reading', label: 'A 5 s: casi cargado', component: 'vm1', at: 5, range: between(4.9, 5.0) },
  ],
  exercises: [
    {
      id: 'tau-medio-segundo',
      prompt: 'Cambia el condensador por uno de 47 µF. ¿Qué tensión tiene ahora a 1 s?',
      hint: 'τ = 10 kΩ · 47 µF = 0,47 s. En 1 s han pasado más de dos constantes de tiempo.',
      checks: [{ kind: 'reading', label: 'A 1 s: unos 4,4 V', component: 'vm1', at: 1, range: around(charge(5, 0.47, 1), 3) }],
      solve: (p) => withProps(p, 'c1', { capacitance: 47e-6 }),
    },
    {
      id: 'tau-dos-segundos',
      prompt: 'Haz que la constante de tiempo sea de 2 s cambiando solo la resistencia.',
      hint: 'R = τ / C = 2 s / 100 µF.',
      checks: [{ kind: 'reading', label: 'A 2 s: 63 % de 5 V', component: 'vm1', at: 2, range: around(charge(5, 2, 2), 2) }],
      solve: (p) => withProps(p, 'r1', { resistance: 20_000 }),
    },
  ],
  quiz: [
    {
      question: '¿Cuánto vale τ con R = 1 kΩ y C = 1 mF?',
      options: ['1 ms', '1 s', '1000 s'],
      answer: 1,
      explanation: '1000 Ω · 0,001 F = 1 s.',
    },
    {
      question: 'Tras una constante de tiempo, el condensador tiene…',
      options: ['el 37 % de la tensión final', 'el 63 % de la tensión final', 'toda la tensión'],
      answer: 1,
      explanation: '1 − e^(−1) ≈ 0,63.',
    },
    {
      question: 'Con un condensador cargado en continua, la corriente…',
      options: ['es máxima', 'es nula', 'cambia de sentido'],
      answer: 1,
      explanation: 'Cargado, el condensador se comporta como un circuito abierto en continua.',
    },
  ],
};
