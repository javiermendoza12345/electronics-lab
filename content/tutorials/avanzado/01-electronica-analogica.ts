import { CircuitBuilder, tutorialProject, withProps, type Tutorial } from '@elab/academy';
import { around, between } from '../shared';

const V = 5;
const R = 10;
const L = 10e-3;
const C = 10e-6;

const circuit = new CircuitBuilder()
  .add('v1', 'power.dc-voltage', 0, 4, { voltage: V })
  .add('r1', 'passive.resistor', 6, 0, { resistance: R })
  .add('l1', 'passive.inductor', 14, 0, { inductance: L })
  .add('c1', 'passive.capacitor', 24, 2, { capacitance: C }, { rotation: 90 })
  .add('vm1', 'instrument.voltmeter', 30, 2, {}, { rotation: 90 })
  .add('gnd', 'power.ground', 0, 12)
  .wire('v1.+', 'r1.1')
  .wire('r1.2', 'l1.1')
  .wire('l1.2', 'c1.1')
  .wire('c1.1', 'vm1.+')
  .wire('vm1.-', 'c1.2')
  .wire('c1.2', 'v1.-', [{ x: 24, y: 10 }])
  .wire('v1.-', 'gnd.G')
  .build();

// Respuesta subamortiguada al escalón: vC(t) = V·[1 − e^(−αt)·(cos ωd·t + α/ωd · sin ωd·t)]
const alpha = R / (2 * L);
const w0 = 1 / Math.sqrt(L * C);
const wd = Math.sqrt(w0 * w0 - alpha * alpha);
const tPeak = Math.PI / wd;
const peak = V * (1 + Math.exp(-alpha * tPeak));

export const electronicaAnalogica: Tutorial = {
  id: 'electronica-analogica',
  level: 'avanzado',
  order: 1,
  title: 'Electrónica analógica: circuito RLC',
  summary: 'Respuesta al escalón de un RLC serie: oscilación, sobreimpulso y amortiguamiento.',
  objective: 'Analizar la **respuesta transitoria** de un circuito RLC serie: calcular su frecuencia natural `ω0 = 1/√(LC)` y su factor de amortiguamiento `ζ = (R/2)·√(C/L)`, predecir el **sobreimpulso** y comprobarlo con el simulador.',
  materials: ['Fuente de 5 V', 'Resistencia de 10 Ω', 'Bobina de 10 mH', 'Condensador de 10 µF', 'Voltímetro', 'Tierra'],
  components: [
    { name: 'Bobina y condensador', description: 'Intercambian energía: el circuito tiende a oscilar a `f0 = ω0 / 2π ≈ 503 Hz`.' },
    { name: 'Resistencia', description: 'Disipa energía y amortigua la oscilación. Con 10 Ω, `ζ ≈ 0,16`: el circuito está **subamortiguado**.' },
  ],
  steps: [
    'Calcula `ω0 = 1/√(10 mH · 10 µF) ≈ 3162 rad/s` y `α = R/2L = 500 s⁻¹`.',
    'El primer máximo llega en `t = π/ωd ≈ 1,0 ms`, con `vC ≈ 5 · (1 + e^(−α·t)) ≈ 8 V`: ¡más que la fuente!',
    'Abre el circuito y simula el **Transitorio** (5 ms). Observa la oscilación amortiguada de `VM1`.',
    'Sube la resistencia hasta el **amortiguamiento crítico**, `R = 2·√(L/C) ≈ 63 Ω`, y comprueba que desaparece el sobreimpulso.',
  ],
  expected: `El condensador llega a unos **${peak.toFixed(1).replace('.', ',')} V** hacia ${(tPeak * 1e3).toFixed(1).replace('.', ',')} ms y oscila hasta estabilizarse en 5 V.`,
  commonErrors: [
    { error: 'Paso de simulación demasiado grande.', fix: 'Con un periodo de 2 ms, un paso de 5 µs da 400 puntos por ciclo: suficiente para ver el pico.' },
    { error: 'Sorprenderse de que vC supere a la fuente.', fix: 'La energía que acumula la bobina sigue cargando el condensador después de alcanzar los 5 V.' },
  ],
  project: tutorialProject({ id: 'tut-electronica-analogica', name: 'Tutorial: circuito RLC', kind: 'analog', circuit, simulation: { analysis: 'tran', tran: { step: 5e-6, stop: 5e-3 } } }),
  checks: [
    { kind: 'reading', label: 'Sobreimpulso: unos 8 V en el primer máximo', component: 'vm1', at: tPeak, range: around(peak, 3) },
    { kind: 'reading', label: 'A 5 ms ya ronda los 5 V', component: 'vm1', at: 5e-3, range: between(4.5, 5.5) },
  ],
  exercises: [
    {
      id: 'sin-sobreimpulso',
      prompt: 'Cambia `R1` para que el condensador se cargue **sin pasar de 5 V** (amortiguamiento crítico o sobreamortiguado).',
      hint: 'R ≥ 2·√(L/C) = 2·√(10 mH / 10 µF) ≈ 63 Ω. Prueba con 68 Ω.',
      checks: [
        { kind: 'reading', label: 'En el instante del antiguo pico no pasa de 5 V', component: 'vm1', at: tPeak, range: between(0, 5) },
        { kind: 'reading', label: 'A 4 ms está prácticamente cargado', component: 'vm1', at: 4e-3, range: between(4.9, 5.01) },
      ],
      solve: (p) => withProps(p, 'r1', { resistance: 68 }),
    },
  ],
  quiz: [
    {
      question: '¿Qué pasa si se aumenta R en un RLC serie?',
      options: ['Oscila más', 'Se amortigua más', 'Cambia la tensión final'],
      answer: 1,
      explanation: 'La resistencia disipa la energía que intercambian L y C.',
    },
    {
      question: 'La frecuencia natural de un LC es…',
      options: ['1/(LC)', '1/√(LC)', 'L/C'],
      answer: 1,
      explanation: 'ω0 = 1/√(LC), en rad/s.',
    },
    {
      question: 'Con ζ < 1 el circuito es…',
      options: ['sobreamortiguado', 'críticamente amortiguado', 'subamortiguado'],
      answer: 2,
      explanation: 'Por debajo de 1 hay oscilación y sobreimpulso.',
    },
  ],
};
