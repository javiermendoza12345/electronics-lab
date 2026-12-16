import { CircuitBuilder, arduinoProgram, tutorialProject, withProps, type Tutorial } from '@elab/academy';
import hex from '@elab/arduino/examples/i2c-lm75/i2c-lm75.hex?raw';
import sketch from '@elab/arduino/examples/i2c-lm75/i2c-lm75.ino?raw';

const circuit = new CircuitBuilder()
  .add('u1', 'board.arduino-uno', 0, 10)
  .add('u2', 'sensor.lm75', 26, 30, { temperature: 25, address: '0x48' })
  .wire('u1.5V', 'u2.VCC', [{ x: 2, y: 30 }])
  .wire('u1.GND', 'u2.GND', [{ x: 4, y: 32 }])
  .wire('u1.A4', 'u2.SDA', [{ x: 16, y: 34 }])
  .wire('u1.A5', 'u2.SCL', [{ x: 18, y: 36 }])
  .build();

export const i2cSpiUart: Tutorial = {
  id: 'i2c-spi-uart',
  level: 'avanzado',
  order: 5,
  title: 'I2C, SPI y UART',
  summary: 'Lee un sensor de temperatura por el bus I2C y envía el resultado por el puerto serie (UART).',
  objective: 'Distinguir los tres buses serie del Arduino y usar dos: **I2C** para leer los registros de un sensor LM75 con la biblioteca `Wire`, y **UART** para enviar la temperatura al monitor serie.',
  materials: ['Arduino Uno', 'Sensor de temperatura I2C LM75'],
  components: [
    { name: 'Bus I2C', description: 'Dos hilos compartidos: SDA (datos, A4) y SCL (reloj, A5). Cada dispositivo tiene una dirección de 7 bits; el LM75 usa 0x48 con A0–A2 a GND.' },
    { name: 'LM75', description: 'Registro 0x00: temperatura en 9 bits con signo, pasos de 0,5 °C, alineada a la izquierda en dos bytes.' },
    { name: 'UART', description: 'El puerto serie de `Serial`: dos hilos (TX y RX), sin reloj, a una velocidad acordada (9600 baudios).' },
    { name: 'SPI', description: 'Cuatro hilos (MOSI, MISO, SCK y uno de selección por dispositivo, en D11, D12, D13 y D10): más rápido que I2C, pero sin direcciones.' },
  ],
  steps: [
    'Abre el proyecto y pulsa **Ejecutar**: el monitor serie muestra «Temperatura: 25.0 C» cada medio segundo.',
    'Lee el código: primero escribe el puntero de registro (0x00) y después pide dos bytes con `Wire.requestFrom()`.',
    'En **Mandos**, cambia la temperatura del sensor y observa el monitor: la lectura avanza en pasos de 0,5 °C.',
    'Cambia la dirección del sensor en sus propiedades: el programa deja de recibir respuesta (NACK).',
  ],
  code: { language: 'arduino-cpp', text: sketch },
  expected: 'El monitor serie muestra **Temperatura: 25.0 C**; si se cambia la temperatura a 30,5 °C, muestra **30.5**.',
  commonErrors: [
    { error: 'Cruzar SDA y SCL.', fix: 'En el Uno, SDA es A4 y SCL es A5. Con los hilos cruzados el sensor no responde.' },
    { error: 'Usar la dirección equivocada.', fix: 'La dirección depende de los pines A0–A2 del sensor: con todos a GND es 0x48.' },
    { error: 'Leer los dos bytes como un número sin signo.', fix: 'La temperatura puede ser negativa: combina los bytes en un `int16_t` y desplaza con signo.' },
  ],
  project: tutorialProject({
    id: 'tut-i2c-spi-uart',
    name: 'Tutorial: I2C, SPI y UART',
    kind: 'arduino',
    circuit,
    simulation: { analysis: 'interactive' },
    code: [arduinoProgram('u1', 'Sensor LM75 por I2C', sketch, hex)],
  }),
  checks: [
    { kind: 'arduino', label: 'El programa lee 25,0 °C del sensor', steps: [{ run: 0.3 }, { expectSerial: 'Temperatura: 25.0 C' }] },
    { kind: 'arduino', label: 'Sigue los cambios de temperatura', steps: [{ sensor: 'u2', value: 30.5 }, { run: 0.6 }, { expectSerial: 'Temperatura: 30.5 C' }] },
  ],
  exercises: [
    {
      id: 'temperatura-40',
      prompt: 'Sube la **temperatura** del sensor a 40 °C en sus propiedades y comprueba que el monitor serie la muestra.',
      hint: 'La propiedad fija la temperatura con la que arranca la simulación.',
      checks: [{ kind: 'arduino', label: 'El monitor muestra 40 °C', steps: [{ run: 0.3 }, { expectSerial: 'Temperatura: 40.0 C' }] }],
      solve: (p) => withProps(p, 'u2', { temperature: 40 }),
    },
    {
      id: 'direccion',
      prompt: 'Cambia la **dirección I2C** del sensor a 0x4A, como si su pin A1 fuera a VCC. ¿Qué muestra el programa?',
      hint: 'El programa sigue llamando a 0x48: ningún dispositivo responde a esa dirección.',
      checks: [{ kind: 'arduino', label: 'El programa avisa de que el sensor no responde', steps: [{ run: 0.3 }, { expectSerial: 'Sin respuesta del sensor' }] }],
      solve: (p) => withProps(p, 'u2', { address: '0x4A' }),
    },
  ],
  quiz: [
    {
      question: '¿Cuántos hilos de señal usa el bus I2C?',
      options: ['Dos: SDA y SCL', 'Cuatro', 'Uno'],
      answer: 0,
      explanation: 'Datos (SDA) y reloj (SCL), compartidos por todos los dispositivos del bus.',
    },
    {
      question: 'Si el LM75 devuelve los bytes 0x19 y 0x80, la temperatura es…',
      options: ['25 °C', '25,5 °C', '-25 °C'],
      answer: 1,
      explanation: '0x1980 >> 7 = 51 medios grados = 25,5 °C.',
    },
    {
      question: '¿Qué bus no necesita reloj compartido?',
      options: ['SPI', 'I2C', 'UART'],
      answer: 2,
      explanation: 'La UART es asíncrona: emisor y receptor acuerdan la velocidad (baudios).',
    },
  ],
};
