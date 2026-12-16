import { CircuitBuilder, arduinoProgram, tutorialProject, withProps, type Tutorial } from '@elab/academy';
import hex from '@elab/arduino/examples/lectura-analogica/lectura-analogica.hex?raw';
import sketch from '@elab/arduino/examples/lectura-analogica/lectura-analogica.ino?raw';
import { between } from '../shared';

const circuit = new CircuitBuilder()
  .add('u1', 'board.arduino-uno', 0, 10)
  .add('rv1', 'passive.potentiometer', 10, 32, { resistance: 10_000, position: 50 })
  .add('r1', 'passive.resistor', 10, 2, { resistance: 10_000 })
  .add('c1', 'passive.capacitor-electrolytic', 18, 2, { capacitance: 10e-6 }, { rotation: 90 })
  .add('vm1', 'instrument.voltmeter', 24, 2, {}, { rotation: 90 })
  // Pin 1 a GND y pin 2 a 5 V: la posición del cursor es la fracción de 5 V que llega a A0.
  .wire('u1.5V', 'rv1.2', [{ x: 2, y: 28 }, { x: 16, y: 28 }])
  .wire('u1.GND', 'rv1.1', [{ x: 4, y: 34 }, { x: 10, y: 34 }])
  .wire('rv1.W', 'u1.A0', [{ x: 13, y: 26 }, { x: 8, y: 26 }])
  .wire('u1.D9', 'r1.1')
  .wire('r1.2', 'c1.+')
  .wire('c1.+', 'vm1.+')
  .wire('vm1.-', 'c1.-')
  .wire('c1.-', 'u1.GND2', [{ x: -2, y: 8 }, { x: -2, y: 10 }])
  .build();

export const adcDac: Tutorial = {
  id: 'adc-y-dac',
  level: 'avanzado',
  order: 3,
  title: 'ADC y DAC',
  summary: 'Convierte una tensión en un número con analogRead() y un número en tensión con PWM y un filtro RC.',
  objective: 'Usar el **conversor analógico-digital** de 10 bits del ATmega328P (`analogRead`, 0–1023) y construir un **conversor digital-analógico** sencillo: una salida PWM filtrada con una red RC cuya tensión media es proporcional al ciclo de trabajo.',
  materials: ['Arduino Uno', 'Potenciómetro de 10 kΩ', 'Resistencia de 10 kΩ', 'Condensador de 10 µF', 'Voltímetro'],
  components: [
    { name: 'Potenciómetro en A0', description: 'Divisor de tensión ajustable entre 0 y 5 V. El ADC lo convierte en `valor = V · 1023 / 5`.' },
    { name: 'Filtro RC en D9', description: 'Con `τ = 10 kΩ · 10 µF = 0,1 s`, mucho mayor que el periodo del PWM (≈ 2 ms), deja pasar solo el valor medio.' },
    { name: 'Voltímetro', description: 'Mide la salida del «DAC»: `V = valor/4 · 5 / 255`.' },
  ],
  steps: [
    'Abre el proyecto y arranca la simulación en **Tiempo real**.',
    'Abre el **Monitor serie**: con el cursor al 50 % llegan valores cercanos a 511.',
    'Lee el voltímetro: unos 2,5 V, la mitad de 5 V, igual que la entrada.',
    'Mueve el cursor del potenciómetro y observa cómo cambian el número y la tensión filtrada.',
  ],
  code: { language: 'arduino-cpp', text: sketch },
  expected: 'Con el cursor al 50 %, el monitor serie muestra unos **511** y el voltímetro marca unos **2,5 V**.',
  commonErrors: [
    { error: 'Esperar 0–255 de analogRead().', fix: 'El ADC es de 10 bits: da de 0 a 1023. analogWrite() admite de 0 a 255, por eso se divide entre 4.' },
    { error: 'Filtro con τ demasiado pequeño.', fix: 'Si τ es comparable al periodo PWM, la salida conserva un rizado grande.' },
  ],
  project: tutorialProject({
    id: 'tut-adc-dac',
    name: 'Tutorial: ADC y DAC',
    kind: 'arduino',
    circuit,
    simulation: { analysis: 'interactive' },
    code: [arduinoProgram('u1', 'Lectura analógica', sketch, hex)],
  }),
  checks: [
    { kind: 'arduino', label: 'El ADC lee unos 511 con el cursor al 50 %', steps: [{ run: 0.35 }, { expectSerialValue: between(500, 523) }] },
    { kind: 'arduino', label: 'La salida filtrada marca unos 2,5 V', steps: [{ run: 1 }, { run: 0.3 }, { expectReading: 'vm1', range: between(2.3, 2.7) }] },
  ],
  exercises: [
    {
      id: 'cursor-20',
      prompt: 'Lleva el cursor del potenciómetro al 20 % (propiedad **Posición del cursor**). ¿Qué número lee el ADC y qué tensión da el DAC?',
      hint: '20 % de 5 V es 1 V: el ADC lee unos 205 y la salida filtrada se queda en torno a 1 V.',
      checks: [
        { kind: 'arduino', label: 'El ADC lee unos 205', steps: [{ run: 0.35 }, { expectSerialValue: between(195, 215) }] },
        { kind: 'arduino', label: 'La salida filtrada marca unos 1 V', steps: [{ run: 1 }, { run: 0.3 }, { expectReading: 'VM1', range: between(0.85, 1.15) }] },
      ],
      solve: (p) => withProps(p, 'rv1', { position: 20 }),
    },
  ],
  quiz: [
    {
      question: '¿Qué valor da analogRead() con 2,5 V en un Uno?',
      options: ['127', 'Unos 511', '2500'],
      answer: 1,
      explanation: '2,5 / 5 · 1023 ≈ 511.',
    },
    {
      question: '¿Cuántos niveles distingue un ADC de 10 bits?',
      options: ['256', '1024', '10'],
      answer: 1,
      explanation: '2¹⁰ = 1024.',
    },
    {
      question: '¿Qué hace el filtro RC en la salida PWM?',
      options: ['Aumenta la frecuencia', 'Deja pasar el valor medio y atenúa el rizado', 'Invierte la señal'],
      answer: 1,
      explanation: 'Es un filtro paso bajo: la componente continua es el ciclo de trabajo por 5 V.',
    },
  ],
};
