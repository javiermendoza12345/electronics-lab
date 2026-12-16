import { CircuitBuilder, arduinoProgram, tutorialProject, type Tutorial } from '@elab/academy';
import hex from '@elab/arduino/examples/interrupcion/interrupcion.hex?raw';
import sketch from '@elab/arduino/examples/interrupcion/interrupcion.ino?raw';
import type { Project } from '@elab/schema';

/** El pulsador va a `pin`; el tutorial lo deja en D3 y el ejercicio lo lleva a D2. */
function schematic(pin: 'D2' | 'D3') {
  return new CircuitBuilder()
    .add('u1', 'board.arduino-uno', 0, 10)
    .add('sw1', 'electromechanical.pushbutton', 24, 4)
    .add('r1', 'passive.resistor', 2, 4, { resistance: 330 })
    .add('led1', 'semiconductor.led', 10, 4, { color: 'amarillo' })
    .wire('u1.D13', 'r1.1')
    .wire('r1.2', 'led1.A')
    .wire('led1.K', 'u1.GND2', [{ x: 16, y: 2 }, { x: -2, y: 2 }, { x: -2, y: 10 }])
    .wire(`u1.${pin}`, 'sw1.1')
    .wire('sw1.2', 'u1.GND', [{ x: 32, y: 4 }, { x: 32, y: 26 }, { x: 4, y: 26 }])
    .build();
}

const project = tutorialProject({
  id: 'tut-programacion-avanzada',
  name: 'Tutorial: interrupciones',
  kind: 'arduino',
  circuit: schematic('D3'),
  simulation: { analysis: 'interactive' },
  code: [arduinoProgram('u1', 'Interrupción externa', sketch, hex)],
});

/** Mueve el cable del pulsador del pin D3 al D2. */
function toD2(p: Project): Project {
  return {
    ...p,
    circuit: {
      ...p.circuit,
      wires: p.circuit.wires.map((w) => ('componentId' in w.from && w.from.componentId === 'u1' && w.from.pinId === 'D3' ? { ...w, from: { componentId: 'u1', pinId: 'D2' } } : w)),
    },
  };
}

const twoPresses = [
  { run: 0.1 },
  { press: 'sw1', closed: true },
  { run: 0.05 },
  { press: 'sw1', closed: false },
  { run: 0.1 },
  { expectSerial: 'pulsaciones: 1\r\n' },
  { expectLed: 'led1', lit: true },
  { press: 'sw1', closed: true },
  { run: 0.05 },
  { press: 'sw1', closed: false },
  { run: 0.1 },
  { expectSerial: 'pulsaciones: 2\r\n' },
  { expectLed: 'led1', lit: false },
] as const;

export const programacionAvanzada: Tutorial = {
  id: 'programacion-avanzada',
  level: 'avanzado',
  order: 6,
  title: 'Programación avanzada de microcontroladores',
  summary: 'Interrupciones externas, variables volatile, secciones críticas y antirrebote con millis().',
  objective: 'Atender un pulsador con una **interrupción externa** (INT0) en lugar de consultarlo en `loop()`: declarar variables `volatile`, leerlas en una **sección crítica** y filtrar rebotes con `millis()`.',
  materials: ['Arduino Uno', 'Pulsador', 'Resistencia de 330 Ω', 'LED amarillo'],
  components: [
    { name: 'INT0 e INT1', description: 'En el ATmega328P solo D2 (INT0) y D3 (INT1) tienen interrupción externa por flanco.' },
    { name: '`volatile`', description: 'Avisa al compilador de que la variable cambia dentro de una interrupción y debe leerse de memoria cada vez.' },
    { name: 'Sección crítica', description: '`noInterrupts()` / `interrupts()` evita leer un contador de 16 bits a medias mientras la interrupción lo modifica.' },
  ],
  steps: [
    'Lee el sketch: `attachInterrupt(digitalPinToInterrupt(2), contar, FALLING)` llama a `contar()` en cada flanco de bajada de D2.',
    'Abre el proyecto y arranca la simulación en **Tiempo real** con el monitor serie abierto.',
    'Pulsa `SW1`: no pasa nada. El pulsador está conectado a D3, pero el programa usa la interrupción de D2.',
    'Mueve el cable del pulsador a D2 (ejercicio) y vuelve a probar: cada pulsación incrementa el contador y cambia el LED.',
  ],
  code: { language: 'arduino-cpp', text: sketch },
  expected: 'Con el pulsador en D3 el contador no avanza. En D2, cada pulsación escribe **pulsaciones: 1**, **pulsaciones: 2**… y el LED cambia de estado.',
  commonErrors: [
    { error: 'Usar delay() o Serial dentro de la interrupción.', fix: 'La rutina de interrupción debe ser corta: aquí solo cuenta, y el resto se hace en loop().' },
    { error: 'Olvidar `volatile`.', fix: 'Sin volatile el compilador puede guardar la variable en un registro y loop() no verá el cambio.' },
    { error: 'Pulsador en un pin sin interrupción.', fix: 'Con attachInterrupt solo valen D2 y D3 en el Uno.' },
  ],
  project,
  checks: [
    {
      kind: 'arduino',
      label: 'En D3 la interrupción INT0 no se dispara',
      steps: [{ run: 0.1 }, { press: 'sw1', closed: true }, { run: 0.05 }, { press: 'sw1', closed: false }, { run: 0.1 }, { expectLed: 'led1', lit: false }, { expectPin: 'D13', level: 'low' }],
    },
  ],
  exercises: [
    {
      id: 'pulsador-en-d2',
      prompt: 'Conecta el pulsador a D2 para que lo atienda INT0. Pulsa dos veces: el contador debe llegar a 2 y el LED encenderse y apagarse.',
      hint: 'Borra el cable que va de D3 al pulsador y une el pulsador con D2.',
      checks: [{ kind: 'arduino', label: 'Cada pulsación se cuenta por interrupción', steps: [...twoPresses] }],
      solve: toD2,
    },
  ],
  quiz: [
    {
      question: '¿Qué pines del Uno tienen interrupción externa?',
      options: ['Todos', 'D2 y D3', 'A0 a A5'],
      answer: 1,
      explanation: 'INT0 está en D2 e INT1 en D3.',
    },
    {
      question: '¿Para qué sirve `volatile`?',
      options: ['Para que la variable ocupe menos', 'Para que se relea de memoria porque puede cambiar en una interrupción', 'Para que sea constante'],
      answer: 1,
      explanation: 'Impide optimizaciones que ocultarían el cambio hecho por la interrupción.',
    },
    {
      question: '¿Por qué se usa millis() en contar()?',
      options: ['Para medir la frecuencia', 'Para ignorar los rebotes del pulsador', 'Para esperar'],
      answer: 1,
      explanation: 'Un pulsador real rebota varios milisegundos; se descartan los flancos demasiado seguidos.',
    },
  ],
};
