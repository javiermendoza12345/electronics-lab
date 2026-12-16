import { CircuitBuilder, tutorialProject, withProps, type Tutorial } from '@elab/academy';
import { around, between } from '../shared';

const circuit = new CircuitBuilder()
  .add('v1', 'power.dc-voltage', 0, 4, { voltage: 5 })
  .add('r1', 'passive.resistor', 6, 0, { resistance: 100 })
  .add('l1', 'passive.inductor', 14, 0, { inductance: 0.1 })
  .add('am1', 'instrument.ammeter', 24, 4, {}, { rotation: 90 })
  .add('gnd', 'power.ground', 0, 12)
  .wire('v1.+', 'r1.1')
  .wire('r1.2', 'l1.1')
  .wire('l1.2', 'am1.+')
  .wire('am1.-', 'v1.-')
  .wire('v1.-', 'gnd.G')
  .build();

/** i(t) = V/R · (1 − e^(−t·R/L)) */
const rise = (v: number, r: number, l: number, t: number): number => (v / r) * (1 - Math.exp((-t * r) / l));

export const inductores: Tutorial = {
  id: 'inductores',
  level: 'intermedio',
  order: 2,
  title: 'Inductores',
  summary: 'Una bobina se opone a los cambios de corriente: la constante de tiempo τ = L / R.',
  objective: 'Comprobar con el análisis transitorio que la corriente de un circuito **RL** no aparece de golpe, sino que crece con la constante de tiempo `τ = L / R` hasta el valor final `V / R`.',
  materials: ['Fuente de 5 V', 'Resistencia de 100 Ω', 'Bobina de 100 mH', 'Amperímetro', 'Tierra'],
  components: [
    { name: 'Bobina (inductor)', description: 'Almacena energía en su campo magnético y se opone a que la corriente cambie bruscamente.' },
    { name: 'Resistencia', description: 'Fija la corriente final, `5 V / 100 Ω = 50 mA`, y junto con L la rapidez: `τ = 0,1 H / 100 Ω = 1 ms`.' },
  ],
  steps: [
    'Abre el circuito; el análisis **Transitorio** está configurado hasta 5 ms.',
    'Simula y observa la corriente de `AM1`: parte de cero y sube hacia 50 mA.',
    'Lee la corriente en t = 1 ms: el 63 % de 50 mA, unos 31,6 mA.',
    'Compara con el condensador: allí la *tensión* tardaba en subir; aquí es la *corriente*.',
  ],
  expected: 'La corriente vale unos **31,6 mA a 1 ms** y casi **50 mA a 5 ms**.',
  commonErrors: [
    { error: 'Esperar el efecto en el punto de operación.', fix: 'En continua y en régimen permanente la bobina ideal es un cable: el efecto solo se ve en el transitorio.' },
    { error: 'Paso de simulación demasiado grande.', fix: 'El paso debe ser mucho menor que τ (aquí 10 µs frente a 1 ms) para ver bien la curva.' },
  ],
  project: tutorialProject({ id: 'tut-inductores', name: 'Tutorial: inductores', kind: 'analog', circuit, simulation: { analysis: 'tran', tran: { step: 1e-5, stop: 5e-3 } } }),
  checks: [
    { kind: 'reading', label: 'A 1 ms (una τ): 63 % de 50 mA', component: 'am1', at: 1e-3, range: around(rise(5, 100, 0.1, 1e-3), 2) },
    { kind: 'reading', label: 'A 5 ms: casi 50 mA', component: 'am1', at: 5e-3, range: between(49e-3, 50.1e-3) },
  ],
  exercises: [
    {
      id: 'bobina-50mh',
      prompt: 'Cambia la bobina por una de 50 mH. ¿Qué corriente hay ahora a 1 ms?',
      hint: 'τ = 50 mH / 100 Ω = 0,5 ms: a 1 ms han pasado dos constantes de tiempo (86 %).',
      checks: [{ kind: 'reading', label: 'A 1 ms: unos 43 mA', component: 'am1', at: 1e-3, range: around(rise(5, 100, 0.05, 1e-3), 3) }],
      solve: (p) => withProps(p, 'l1', { inductance: 0.05 }),
    },
  ],
  quiz: [
    {
      question: '¿Cuánto vale τ en un circuito RL con L = 10 mH y R = 10 Ω?',
      options: ['100 ms', '1 ms', '0,1 ms'],
      answer: 1,
      explanation: 'τ = L / R = 0,01 / 10 = 1 ms.',
    },
    {
      question: 'Una bobina se opone a…',
      options: ['los cambios de tensión', 'los cambios de corriente', 'la corriente continua'],
      answer: 1,
      explanation: 'La tensión de la bobina es L · di/dt: cuanto más rápido cambia la corriente, más se opone.',
    },
    {
      question: 'En régimen permanente de continua, una bobina ideal se comporta como…',
      options: ['un circuito abierto', 'un cable', 'una fuente'],
      answer: 1,
      explanation: 'Con corriente constante, di/dt = 0 y su tensión es nula.',
    },
  ],
};
