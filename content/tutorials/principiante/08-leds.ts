import { CircuitBuilder, tutorialProject, withProps, type Tutorial } from '@elab/academy';
import { between } from '../shared';

const circuit = new CircuitBuilder()
  .add('v1', 'power.dc-voltage', 0, 8, { voltage: 5 })
  .add('r1', 'passive.resistor', 6, 0, { resistance: 330 })
  .add('led1', 'semiconductor.led', 14, 0, { color: 'rojo' })
  .add('am1', 'instrument.ammeter', 22, 0)
  .add('r2', 'passive.resistor', 6, 4, { resistance: 330 })
  .add('led2', 'semiconductor.led', 14, 4, { color: 'verde' })
  .add('am2', 'instrument.ammeter', 22, 4)
  .add('gnd', 'power.ground', 0, 16)
  .wire('v1.+', 'r1.1', [{ x: 0, y: 0 }])
  .wire('r1.1', 'r2.1')
  .chain('r1.2', 'led1.A')
  .chain('led1.K', 'am1.+')
  .chain('r2.2', 'led2.A')
  .chain('led2.K', 'am2.+')
  .wire('am1.-', 'am2.-')
  .wire('am2.-', 'v1.-', [{ x: 28, y: 14 }])
  .wire('v1.-', 'gnd.G')
  .build();

export const leds: Tutorial = {
  id: 'leds',
  level: 'principiante',
  order: 8,
  title: 'LEDs',
  summary: 'Calcula la resistencia de un LED según su color y la corriente que quieres.',
  objective: 'Calcular la resistencia limitadora de un LED con `R = (Vfuente − Vf) / I`, sabiendo que la tensión directa `Vf` depende del color, y comprobar la corriente simulando.',
  materials: ['Fuente de 5 V', 'Dos resistencias de 330 Ω', 'LED rojo y LED verde', 'Dos amperímetros', 'Tierra'],
  components: [
    { name: 'LED rojo', description: 'Tensión directa de unos 1,8–2 V.' },
    { name: 'LED verde', description: 'Tensión directa algo mayor, alrededor de 2 V en este modelo.' },
    { name: 'Resistencia limitadora', description: 'Una por LED: si dos LED comparten resistencia, el de menor Vf se lleva casi toda la corriente.' },
  ],
  steps: [
    'Abre el circuito: cada LED tiene su resistencia y su amperímetro, y las dos ramas están en paralelo con la fuente.',
    'Simula el **Punto de operación** y lee la corriente de cada LED.',
    'Calcula la resistencia para 20 mA en el LED verde: `R = (5 − 2,1) / 0,02 ≈ 145 Ω`.',
    'Cambia `R2` a 150 Ω y vuelve a simular.',
  ],
  expected: 'Los dos LED se encienden con unos **9 mA** cada uno.',
  commonErrors: [
    { error: 'Conectar el LED sin resistencia.', fix: 'El LED no limita su propia corriente: sin resistencia se destruye.' },
    { error: 'Una resistencia para varios LED en paralelo.', fix: 'Pon una resistencia en serie con cada LED.' },
    { error: 'LED al revés.', fix: 'El ánodo (`A`, pata larga) va hacia el positivo.' },
  ],
  project: tutorialProject({ id: 'tut-leds', name: 'Tutorial: LEDs', kind: 'analog', circuit }),
  checks: [
    { kind: 'led', label: 'El LED rojo se enciende', component: 'led1', lit: true },
    { kind: 'led', label: 'El LED verde se enciende', component: 'led2', lit: true },
    { kind: 'reading', label: 'LED rojo: unos 9 mA', component: 'am1', range: between(8e-3, 10.5e-3) },
    { kind: 'reading', label: 'LED verde: unos 9 mA', component: 'am2', range: between(7.5e-3, 10.5e-3) },
  ],
  exercises: [
    {
      id: 'verde-20ma',
      prompt: 'Cambia `R2` para que el LED verde conduzca unos 20 mA.',
      hint: 'R = (5 V − Vf) / 0,02 A. Usa el valor comercial de 150 Ω.',
      checks: [{ kind: 'reading', label: 'LED verde: 18–22 mA', component: 'am2', range: between(18e-3, 22e-3) }],
      solve: (p) => withProps(p, 'r2', { resistance: 150 }),
    },
    {
      id: 'led-azul',
      prompt: 'Cambia el LED rojo por uno azul (propiedad **Color**) sin tocar `R1`. ¿Qué le pasa a la corriente y por qué?',
      hint: 'El LED azul tiene una tensión directa cercana a 3 V: a la resistencia le queda menos tensión y la corriente baja a unos 6 mA.',
      checks: [{ kind: 'reading', label: 'LED de R1: la corriente baja a 4–7 mA', component: 'am1', range: between(4e-3, 7e-3) }],
      solve: (p) => withProps(p, 'led1', { color: 'azul' }),
    },
  ],
  quiz: [
    {
      question: 'Fuente de 9 V, LED de 2 V y 10 mA. ¿Qué resistencia necesitas?',
      options: ['900 Ω', '700 Ω', '200 Ω'],
      answer: 1,
      explanation: '(9 − 2) / 0,01 = 700 Ω (en la práctica, 680 Ω).',
    },
    {
      question: '¿Qué LED tiene mayor tensión directa?',
      options: ['Rojo', 'Azul', 'Todos igual'],
      answer: 1,
      explanation: 'Cuanto más corta la longitud de onda (más hacia el azul), mayor es la tensión directa.',
    },
    {
      question: 'Por qué no conviene una sola resistencia para dos LED en paralelo?',
      options: ['Porque se apagan los dos', 'Porque la corriente no se reparte por igual', 'Porque cambia el color'],
      answer: 1,
      explanation: 'El LED con menor tensión directa conduce casi toda la corriente.',
    },
  ],
};
