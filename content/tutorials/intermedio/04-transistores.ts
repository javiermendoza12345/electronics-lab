import { CircuitBuilder, tutorialProject, withProps, type Tutorial } from '@elab/academy';
import { between } from '../shared';

const circuit = new CircuitBuilder()
  .add('v1', 'power.dc-voltage', 0, 4, { voltage: 5 })
  .add('gnd', 'power.ground', 0, 12)
  // Colector: 5 V → RC → LED → amperímetro → C.
  .add('rc', 'passive.resistor', 6, 0, { resistance: 220 }, { ref: 'RC' })
  .add('led1', 'semiconductor.led', 14, 0, { color: 'rojo' })
  .add('am2', 'instrument.ammeter', 22, 0, {}, { ref: 'AM2' })
  // Base: 5 V → interruptor → RB → amperímetro → B.
  .add('s1', 'electromechanical.switch-spst', 4, 6, { closed: true })
  .add('rb', 'passive.resistor', 12, 6, { resistance: 10_000 }, { ref: 'RB' })
  .add('am1', 'instrument.ammeter', 20, 6, {}, { ref: 'AM1' })
  .add('q1', 'semiconductor.npn', 28, 6, { model: '2N2222' })
  .add('vm1', 'instrument.voltmeter', 40, 3, {}, { rotation: 90 })
  .wire('v1.+', 'rc.1', [{ x: 0, y: 0 }])
  .wire('v1.+', 's1.1', [{ x: 2, y: 4 }, { x: 2, y: 6 }])
  .chain('rc.2', 'led1.A')
  .chain('led1.K', 'am2.+')
  .wire('am2.-', 'q1.C', [{ x: 32, y: 0 }])
  .chain('s1.2', 'rb.1')
  .chain('rb.2', 'am1.+')
  .chain('am1.-', 'q1.B')
  .wire('q1.C', 'vm1.+')
  .wire('vm1.-', 'q1.E')
  .wire('q1.E', 'gnd.G', [{ x: 32, y: 12 }])
  .wire('v1.-', 'gnd.G')
  .build();

export const transistores: Tutorial = {
  id: 'transistores',
  level: 'intermedio',
  order: 4,
  title: 'Transistores',
  summary: 'Usa un transistor NPN como interruptor: una corriente de base pequeña enciende un LED.',
  objective: 'Comprender que en un transistor bipolar la corriente de base controla la de colector (`IC = β·IB` en zona activa) y usarlo como interruptor en **saturación**, donde `VCE` cae a unas décimas de voltio.',
  materials: ['Fuente de 5 V', 'Transistor NPN 2N2222', 'Resistencia de base de 10 kΩ', 'Resistencia de 220 Ω', 'LED rojo', 'Interruptor', 'Dos amperímetros y un voltímetro'],
  components: [
    { name: 'Transistor NPN', description: 'Base (B), colector (C) y emisor (E). Conduce de colector a emisor cuando entra corriente por la base y `VBE` llega a unos 0,7 V.' },
    { name: 'Resistencia de base', description: 'Limita la corriente de base: `IB = (5 − 0,7) / 10 kΩ ≈ 0,43 mA`.' },
    { name: 'Carga en el colector', description: 'LED con 220 Ω: si el transistor satura, `IC ≈ (5 − 1,8 − 0,1) / 220 ≈ 14 mA`, mucho menos que `β·IB`.' },
  ],
  steps: [
    'Abre el circuito: el interruptor S1 alimenta la base a través de RB; el LED y RC están en el colector.',
    'Simula el **Punto de operación** con S1 cerrado y anota IB (AM1), IC (AM2) y VCE (VM1).',
    'Calcula `β·IB` con β ≈ 250: unos 100 mA. La resistencia del LED solo deja pasar 14 mA, así que el transistor está **saturado**.',
    'Abre S1 y simula otra vez: sin corriente de base, el LED se apaga.',
  ],
  expected: 'Con S1 cerrado: IB ≈ **0,43 mA**, IC ≈ **14 mA**, VCE por debajo de **0,2 V** y el LED encendido.',
  commonErrors: [
    { error: 'Conectar la base directamente a 5 V sin resistencia.', fix: 'La unión base-emisor es un diodo: sin resistencia la corriente de base se dispara.' },
    { error: 'Confundir colector y emisor.', fix: 'En un NPN la flecha está en el emisor y apunta hacia fuera; el emisor va a tierra.' },
    { error: 'Una RB tan grande que no satura.', fix: 'Para usarlo como interruptor, `IB` debe superar `IC/β` con margen (de 5 a 10 veces).' },
  ],
  project: tutorialProject({ id: 'tut-transistores', name: 'Tutorial: Transistores', kind: 'analog', circuit }),
  checks: [
    { kind: 'led', label: 'El LED del colector se enciende', component: 'led1', lit: true },
    { kind: 'reading', label: 'Corriente de base: unos 0,43 mA', component: 'am1', range: between(0.38e-3, 0.48e-3) },
    { kind: 'reading', label: 'Corriente de colector: unos 14 mA', component: 'am2', range: between(12.5e-3, 15e-3) },
    { kind: 'reading', label: 'Saturado: VCE < 0,2 V', component: 'vm1', range: between(0, 0.2) },
  ],
  exercises: [
    {
      id: 'abrir-interruptor',
      prompt: 'Abre el interruptor **S1** (propiedad **Cerrado**) y comprueba que el LED se apaga.',
      hint: 'Sin corriente de base el transistor está en corte: no conduce de colector a emisor.',
      checks: [{ kind: 'led', label: 'El LED se apaga', component: 'led1', lit: false }],
      solve: (p) => withProps(p, 's1', { closed: false }),
    },
    {
      id: 'zona-activa',
      prompt: 'Cambia **RB** a 1 MΩ. Ahora IB es tan pequeña que el transistor sale de saturación: comprueba que `IC ≈ β·IB`, alrededor de 1 mA.',
      hint: 'IB = (5 − 0,6) / 1 MΩ ≈ 4,4 µA; con β ≈ 250, IC ≈ 1,1 mA.',
      checks: [{ kind: 'reading', label: 'Zona activa: IC entre 0,8 y 1,4 mA', component: 'am2', range: between(0.8e-3, 1.4e-3) }],
      solve: (p) => withProps(p, 'rb', { resistance: 1e6 }),
    },
  ],
  quiz: [
    {
      question: 'En zona activa, si β = 200 e IB = 50 µA, ¿cuánto vale IC?',
      options: ['4 mA', '10 mA', '250 µA'],
      answer: 1,
      explanation: 'IC = β·IB = 200 · 50 µA = 10 mA.',
    },
    {
      question: '¿Qué indica una VCE de 0,1 V con el transistor conduciendo?',
      options: ['Que está en corte', 'Que está saturado', 'Que está roto'],
      answer: 1,
      explanation: 'En saturación el transistor se comporta casi como un interruptor cerrado.',
    },
    {
      question: '¿Para qué sirve la resistencia de base?',
      options: ['Para limitar la corriente de base', 'Para aumentar β', 'Para proteger el LED'],
      answer: 0,
      explanation: 'La unión base-emisor es un diodo: necesita una resistencia en serie como un LED.',
    },
  ],
};
