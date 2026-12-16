import { CircuitBuilder, tutorialProject, type Tutorial } from '@elab/academy';
import type { Project } from '@elab/schema';
import { between } from '../shared';

const circuit = new CircuitBuilder()
  .add('v1', 'power.dc-voltage', 0, 8, { voltage: 5 })
  .add('r1', 'passive.resistor', 6, 0, { resistance: 1000 })
  .add('d1', 'semiconductor.diode', 14, 0, { model: '1N4148' })
  .add('am1', 'instrument.ammeter', 22, 0)
  .add('vm1', 'instrument.voltmeter', 14, -4)
  .add('r2', 'passive.resistor', 6, 6, { resistance: 1000 })
  .add('d2', 'semiconductor.diode', 20, 6, { model: '1N4148' }, { rotation: 180 })
  .add('am2', 'instrument.ammeter', 22, 6)
  .add('gnd', 'power.ground', 0, 16)
  .wire('v1.+', 'r1.1', [{ x: 0, y: 0 }])
  .wire('r1.1', 'r2.1')
  .wire('r1.2', 'd1.A')
  .wire('d1.K', 'am1.+')
  .wire('vm1.+', 'd1.A')
  .wire('vm1.-', 'd1.K')
  // D2 está al revés: su cátodo mira a la resistencia.
  .wire('r2.2', 'd2.K')
  .wire('d2.A', 'am2.+')
  .wire('am1.-', 'am2.-')
  .wire('am2.-', 'v1.-', [{ x: 28, y: 14 }])
  .wire('v1.-', 'gnd.G')
  .build();

/** Da la vuelta a un diodo: intercambia sus conexiones de ánodo y cátodo. */
function reverse(project: Project, componentId: string): Project {
  const swap = (pin: string): string => (pin === 'A' ? 'K' : 'A');
  const fix = <E extends { componentId: string; pinId: string } | { junctionId: string }>(e: E): E =>
    'componentId' in e && e.componentId === componentId ? { ...e, pinId: swap(e.pinId) } : e;
  return { ...project, circuit: { ...project.circuit, wires: project.circuit.wires.map((w) => ({ ...w, from: fix(w.from), to: fix(w.to) })) } };
}

export const diodos: Tutorial = {
  id: 'diodos',
  level: 'intermedio',
  order: 3,
  title: 'Diodos',
  summary: 'El diodo deja pasar la corriente en un solo sentido: polarización directa e inversa.',
  objective: 'Comprobar que un diodo de silicio conduce en **polarización directa** con una caída de unos 0,6–0,7 V y bloquea la corriente en **polarización inversa**.',
  materials: ['Fuente de 5 V', 'Dos resistencias de 1 kΩ', 'Dos diodos 1N4148', 'Dos amperímetros', 'Voltímetro', 'Tierra'],
  components: [
    { name: 'Diodo 1N4148', description: 'Diodo de señal de silicio. El ánodo `A` debe estar a más tensión que el cátodo `K` para que conduzca.' },
    { name: 'Rama de D1', description: 'Diodo en directa: conduce.' },
    { name: 'Rama de D2', description: 'El mismo diodo conectado al revés: no conduce.' },
  ],
  steps: [
    'Abre el circuito y simula el **Punto de operación**.',
    'Lee la caída de tensión de D1 en `VM1`: unos 0,65 V.',
    'Calcula la corriente de D1: `(5 − 0,65) / 1 kΩ ≈ 4,3 mA`, y compárala con `AM1`.',
    'Fíjate en `AM2`: con D2 en inversa la corriente es prácticamente nula.',
  ],
  expected: 'D1 conduce unos **4,3 mA** con **0,6–0,7 V**; por D2 no circula corriente.',
  commonErrors: [
    { error: 'Confundir ánodo y cátodo.', fix: 'En el símbolo, la raya es el cátodo; en el componente real, la banda pintada.' },
    { error: 'Pensar que la caída del diodo es cero.', fix: 'Un diodo de silicio en conducción tiene unos 0,6–0,7 V entre sus terminales.' },
  ],
  project: tutorialProject({ id: 'tut-diodos', name: 'Tutorial: diodos', kind: 'analog', circuit }),
  checks: [
    { kind: 'reading', label: 'D1 en directa: 0,6–0,75 V', component: 'vm1', range: between(0.6, 0.75) },
    { kind: 'reading', label: 'D1 conduce unos 4,3 mA', component: 'am1', range: between(4.1e-3, 4.5e-3) },
    { kind: 'reading', label: 'D2 en inversa: sin corriente', component: 'am2', range: between(-1e-6, 1e-6) },
  ],
  exercises: [
    {
      id: 'girar-d2',
      prompt: 'Conecta D2 en el sentido correcto para que también conduzca.',
      hint: 'Borra los dos cables de D2 y vuelve a unirlos al revés: el ánodo hacia la resistencia `R2`.',
      checks: [{ kind: 'reading', label: 'D2 conduce unos 4,3 mA', component: 'am2', range: between(4.1e-3, 4.5e-3) }],
      solve: (p) => reverse(p, 'd2'),
    },
  ],
  quiz: [
    {
      question: 'Un diodo conduce cuando…',
      options: ['el cátodo está a más tensión que el ánodo', 'el ánodo está a más tensión que el cátodo', 'siempre'],
      answer: 1,
      explanation: 'Eso es la polarización directa.',
    },
    {
      question: '¿Qué caída tiene un diodo de silicio conduciendo?',
      options: ['Unos 0,6–0,7 V', 'Unos 5 V', 'Nada'],
      answer: 0,
      explanation: 'Es la tensión típica de la unión PN de silicio.',
    },
    {
      question: 'Para qué se usa un diodo en serie con la alimentación?',
      options: ['Para subir la tensión', 'Para proteger contra la polaridad invertida', 'Para limitar la corriente'],
      answer: 1,
      explanation: 'Si se conecta la fuente al revés, el diodo bloquea la corriente.',
    },
  ],
};
