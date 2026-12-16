import { CircuitBuilder, arduinoProgram, tutorialProject, withProps, type Tutorial } from '@elab/academy';
import hex from '@elab/arduino/examples/pwm-niveles/pwm-niveles.hex?raw';
import sketch from '@elab/arduino/examples/pwm-niveles/pwm-niveles.ino?raw';
import { between } from '../shared';

const circuit = new CircuitBuilder()
  .add('u1', 'board.arduino-uno', 0, 10)
  // D9 — RB — base del NPN; 5 V — motor — colector; emisor a GND; diodo en antiparalelo con el motor.
  .add('rb', 'passive.resistor', 32, 4, { resistance: 1000 })
  .add('q1', 'semiconductor.npn', 40, 4, { model: '2N2222' })
  .add('m1', 'actuator.dc-motor', 44, -10, {}, { rotation: 90 })
  .add('d1', 'semiconductor.diode', 50, -4, { model: '1N4007' }, { rotation: 270 })
  .wire('u1.D9', 'rb.1', [{ x: 10, y: 4 }])
  .chain('rb.2', 'q1.B')
  .wire('m1.-', 'q1.C')
  .wire('q1.C', 'd1.A', [{ x: 50, y: 1 }])
  .wire('d1.K', 'm1.+')
  .wire('u1.5V', 'm1.+', [{ x: 2, y: 30 }, { x: 56, y: 30 }, { x: 56, y: -12 }, { x: 44, y: -12 }])
  .wire('q1.E', 'u1.GND', [{ x: 44, y: 28 }, { x: 4, y: 28 }])
  .build();

export const actuadores: Tutorial = {
  id: 'actuadores',
  level: 'intermedio',
  order: 8,
  title: 'Actuadores',
  summary: 'Mueve un motor de corriente continua desde un pin del Arduino con un transistor y PWM.',
  objective: 'Gobernar un **actuador** que necesita más corriente de la que da un pin (unos 20 mA) con un transistor como interruptor, proteger el circuito con un **diodo de libre circulación** y regular la velocidad con PWM.',
  materials: ['Arduino Uno', 'Motor de CC de 5 V', 'Transistor NPN 2N2222', 'Resistencia de 1 kΩ', 'Diodo 1N4007'],
  components: [
    { name: 'Motor de CC', description: 'Bobinado de 5 Ω con fuerza contraelectromotriz: sin carga consume unos 170 mA y gira a casi 8000 rpm. La velocidad se ve en **Lecturas**.' },
    { name: 'Transistor NPN', description: 'El pin D9 solo aporta la corriente de base (unos 4 mA); la del motor pasa de colector a emisor.' },
    { name: 'Diodo de libre circulación', description: 'Al cortar el transistor, la inductancia del motor intenta mantener la corriente: el diodo le da un camino y evita una sobretensión en el colector.' },
    { name: 'Zumbador activo', description: 'Otro actuador habitual: se conecta igual que el motor y suena cuando recibe su tensión mínima.' },
  ],
  steps: [
    'Abre el proyecto y pulsa **Ejecutar**. El programa cambia el ciclo de trabajo de D9 cada medio segundo: 0, 25, 50, 75 y 100 %.',
    'En **Lecturas** observa la velocidad del motor: sube a cada nivel y tarda unas décimas de segundo en estabilizarse por la inercia del eje.',
    'Mira el monitor serie: el programa indica el valor de `analogWrite()` en cada momento.',
    'Fíjate en el diodo D1: está en antiparalelo con el motor, con el cátodo hacia los 5 V.',
  ],
  code: { language: 'arduino-cpp', text: sketch },
  expected: 'El motor está parado con 0 % y gira a unas **7700 rpm** con el 100 % del ciclo de trabajo.',
  commonErrors: [
    { error: 'Conectar el motor directamente al pin del Arduino.', fix: 'Un pin da como mucho 20–40 mA: el motor necesita un transistor (o un driver) que conmute su corriente.' },
    { error: 'Olvidar el diodo de libre circulación.', fix: 'Al cortar la corriente, la bobina genera picos de tensión que pueden destruir el transistor.' },
    { error: 'Esperar que la velocidad cambie al instante.', fix: 'La inercia del rotor introduce una constante de tiempo mecánica de unas décimas de segundo.' },
  ],
  project: tutorialProject({
    id: 'tut-actuadores',
    name: 'Tutorial: Actuadores',
    kind: 'arduino',
    circuit,
    simulation: { analysis: 'interactive' },
    code: [arduinoProgram('u1', 'PWM por niveles', sketch, hex)],
  }),
  checks: [
    // El programa cambia de nivel cada 0,5 s: se mide la media del último 0,1 s de cada nivel.
    { kind: 'arduino', label: 'Con 0 % el motor está parado', steps: [{ run: 0.4 }, { run: 0.1 }, { expectActuator: 'm1', range: between(0, 10) }] },
    {
      kind: 'arduino',
      label: 'Con 100 % el motor gira a unas 7700 rpm',
      steps: [{ run: 2.4 }, { run: 0.1 }, { expectActuator: 'm1', range: between(7300, 7960) }],
    },
  ],
  exercises: [
    {
      id: 'carga-mecanica',
      prompt: 'Simula una carga en el eje: sube el **rozamiento** del motor a 4·10⁻⁶ N·m·s y comprueba que, con el 100 %, la velocidad baja a unas 5200 rpm.',
      hint: 'Con más carga, la fuerza contraelectromotriz es menor: el motor gira más despacio y consume más corriente.',
      checks: [{ kind: 'arduino', label: 'Con carga, a tope gira entre 4800 y 5600 rpm', steps: [{ run: 2.4 }, { run: 0.1 }, { expectActuator: 'm1', range: between(4800, 5600) }] }],
      solve: (p) => withProps(p, 'm1', { friction: 4e-6 }),
    },
  ],
  quiz: [
    {
      question: '¿Por qué se usa un transistor entre el Arduino y el motor?',
      options: ['Porque el pin no puede dar la corriente del motor', 'Para invertir el sentido de giro', 'Para medir la velocidad'],
      answer: 0,
      explanation: 'El pin solo controla la base; la corriente del motor la conmuta el transistor.',
    },
    {
      question: '¿Qué hace el diodo en paralelo con el motor?',
      options: ['Aumenta la velocidad', 'Absorbe la corriente de la bobina al cortar el transistor', 'Rectifica la alimentación'],
      answer: 1,
      explanation: 'La inductancia mantiene la corriente un instante: el diodo le da un camino seguro.',
    },
    {
      question: 'Con PWM al 50 %, el motor…',
      options: ['se para a cada pulso', 'gira a una velocidad intermedia por su inercia', 'gira igual que al 100 %'],
      answer: 1,
      explanation: 'El periodo del PWM (unos 2 ms) es mucho menor que la constante de tiempo mecánica: el motor responde a la tensión media.',
    },
  ],
};
