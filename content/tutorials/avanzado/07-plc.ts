import { tutorialProject, type Tutorial } from '@elab/academy';
import { START_STOP_ST } from '@elab/plc';
import { START_STOP_STEPS, THERMAL_TRIP_STEPS, startStopProgram } from './plc-common';

/** El programa del tutorial aún no gestiona el piloto de avería: lo añade el ejercicio. */
const BASE_ST = START_STOP_ST.replace('piloto_averia := NOT termico;\n', '');

export const plc: Tutorial = {
  id: 'plc',
  level: 'avanzado',
  order: 7,
  title: 'PLC',
  summary: 'El autómata programable: entradas, salidas, ciclo de escaneo y Texto Estructurado.',
  objective: 'Entender cómo trabaja un **PLC**: en cada **ciclo de escaneo** lee las entradas, ejecuta el programa de arriba abajo y escribe las salidas. Programar en **Texto Estructurado (ST)** el arranque y paro de un motor con enclavamiento.',
  materials: ['PLC con entradas %IX0.0–%IX0.2 y salidas %QX0.0–%QX0.2', 'Proceso: motor con contactor, pulsadores de marcha y paro, relé térmico y pilotos'],
  components: [
    { name: 'Pulsador de marcha (NA)', description: 'Normalmente abierto: vale 1 solo mientras se pulsa (`%IX0.0`).' },
    { name: 'Pulsador de paro (NC)', description: 'Normalmente cerrado: vale 1 en reposo y 0 al pulsarlo (`%IX0.1`). Si se rompe el cable, el motor para: es más seguro.' },
    { name: 'Relé térmico (NC)', description: 'Protege el motor de sobrecargas: al dispararse abre su contacto (`%IX0.2`).' },
    { name: 'Contactor KM1', description: 'Salida `%QX0.0`: arranca el motor.' },
  ],
  steps: [
    'Abre el proyecto: se abre el laboratorio PLC con el editor de **Texto Estructurado**.',
    'Lee la línea clave: `motor := (marcha OR motor) AND paro AND termico;`. El propio `motor` mantiene la marcha al soltar el pulsador: es el **enclavamiento**.',
    'Pulsa **RUN** y acciona *Marcha*: el motor arranca y sigue en marcha al soltar el pulsador.',
    'Pulsa *Paro*: el motor se detiene.',
  ],
  code: { language: 'st', text: BASE_ST },
  expected: 'El motor arranca con un pulso de **Marcha**, se mantiene encendido al soltarlo y para con **Paro**.',
  commonErrors: [
    { error: 'Olvidar el enclavamiento.', fix: 'Sin `OR motor`, el motor solo gira mientras se mantiene pulsado Marcha.' },
    { error: 'Tratar el paro NC como NA.', fix: 'El paro vale 1 en reposo: en la ecuación aparece sin negar (`AND paro`).' },
    { error: 'Escribir en una entrada.', fix: 'Las entradas %I las escribe el proceso; el compilador rechaza asignarlas.' },
  ],
  project: tutorialProject({ id: 'tut-plc', name: 'Tutorial: PLC', kind: 'plc', plc: startStopProgram('st', { st: BASE_ST }) }),
  checks: [{ kind: 'plc', label: 'Marcha con enclavamiento y paro', steps: START_STOP_STEPS }],
  exercises: [
    {
      id: 'piloto-averia',
      prompt: 'Añade al programa la línea que enciende el **piloto de avería** (`piloto_averia`, `%QX0.2`) cuando se dispara el relé térmico.',
      hint: 'El térmico es NC: vale 0 al dispararse. `piloto_averia := NOT termico;`',
      checks: [{ kind: 'plc', label: 'El térmico para el motor y enciende el piloto rojo', steps: THERMAL_TRIP_STEPS }],
      solve: (p) => ({ ...p, plc: startStopProgram('st') }),
    },
  ],
  quiz: [
    {
      question: '¿En qué orden trabaja un PLC en cada ciclo?',
      options: ['Escribe salidas, lee entradas, ejecuta', 'Lee entradas, ejecuta el programa, escribe salidas', 'Ejecuta solo cuando cambia una entrada'],
      answer: 1,
      explanation: 'Es el ciclo de escaneo: entradas, programa y salidas, una y otra vez.',
    },
    {
      question: '¿Por qué el pulsador de paro es normalmente cerrado?',
      options: ['Por costumbre', 'Porque si se corta el cable el motor se para', 'Porque gasta menos'],
      answer: 1,
      explanation: 'Un fallo del cableado equivale a pulsar paro: es un diseño a prueba de fallos.',
    },
    {
      question: '¿Qué es el enclavamiento?',
      options: ['Un bloqueo mecánico', 'Mantener la salida activa con su propio contacto', 'Un temporizador'],
      answer: 1,
      explanation: 'La salida se realimenta: `motor := (marcha OR motor) …`.',
    },
  ],
};
