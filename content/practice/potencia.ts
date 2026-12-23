import { CircuitBuilder, withProps } from '@elab/academy';
import { between } from '../tutorials/shared';
import { DOWN, practiceProject } from './helpers';
import type { PracticeProject } from './model';

// ───────────────────────── Linterna a pilas ─────────────────────────

export const linterna: PracticeProject = {
  id: 'linterna-autonomia',
  level: 'basico',
  title: 'Linterna a pilas: ¿cuánto dura?',
  summary: 'Un LED con una pila de 9 V que se gasta de verdad: mide su consumo y calcula las horas de luz.',
  concepts: ['Capacidad en mAh', 'Resistencia interna', 'Autonomía'],
  explanation: [
    'Una pila guarda una cantidad de carga, su **capacidad**. Una de 9 V tiene unos 550 mAh: puede dar 55 mA durante 10 horas, o 5,5 mA durante 100.',
    'El LED gasta `I = (9,4 V − 3 V) / 470 Ω ≈ 14 mA`, así que la cuenta rápida es `550 mAh / 14 mA ≈ 39 h`.',
    'Es una estimación: la tensión y la corriente bajan a medida que la pila se vacía, y por debajo de 5,4 V se da por agotada aunque le quede algo dentro.',
  ],
  steps: ['Simula el **Punto de operación**.', 'Abre la pestaña **Consumo** de los resultados: verás la potencia, la energía al día y las horas que le quedan a BT1.', 'Cambia **Horas de uso al día** a 1 para saber cuántos días duraría.'],
  expected: 'Con la pila nueva hay unos **9,4 V**, el LED luce y la pestaña **Consumo** da unas **39 horas** de luz seguida.',
  variations: [
    {
      text: 'Baja la carga inicial de BT1 al 20 %: la tensión cae a menos de 7 V y el LED luce menos.',
      apply: (p) => withProps(p, 'bt1', { charge: 20 }),
      checks: [{ kind: 'reading', label: 'Con el 20 % de carga la pila da menos de 7 V', component: 'vm1', range: between(6, 7) }],
    },
    { text: 'Sube R1 a 2200 Ω: el LED luce bastante menos, pero la pila dura varios días.' },
  ],
  project: practiceProject('linterna-autonomia', 'Linterna a pilas', {
    kind: 'analog',
    circuit: new CircuitBuilder()
      .add('bt1', 'power.battery', 0, 0, { type: 'Pila de 9 V' })
      .add('s1', 'electromechanical.switch-spst', 8, 0, { closed: true })
      .add('r1', 'passive.resistor', 16, 0, { resistance: 470 })
      .add('d1', 'semiconductor.led', 24, 0, { color: 'blanco' }, DOWN)
      .add('vm1', 'instrument.voltmeter', -10, 0, {}, DOWN)
      .add('gnd', 'power.ground', 0, 8)
      .chain('vm1.+', 'bt1.+', 's1.1')
      .chain('s1.2', 'r1.1')
      .chain('r1.2', 'd1.A')
      .chain('vm1.-', 'bt1.-', 'd1.K')
      .wire('bt1.-', 'gnd.G')
      .build(),
  }),
  checks: [
    { kind: 'reading', label: 'La pila nueva da unos 9,4 V', component: 'vm1', range: between(9.2, 9.6) },
    { kind: 'led', label: 'El LED luce', component: 'd1', lit: true },
  ],
};

// ───────────────────────── Cargador solar ─────────────────────────

export const cargadorSolar: PracticeProject = {
  id: 'cargador-solar',
  level: 'intermedio',
  title: 'Cargador solar de una batería',
  summary: 'Un panel de 7,2 V carga una batería de litio de día, y un diodo impide que la descargue de noche.',
  concepts: ['Panel solar', 'Diodo de bloqueo', 'Carga de una batería'],
  explanation: [
    'Un panel solar es una **fuente de corriente**: con pleno sol da unos 200 mA, casi iguales con cualquier tensión hasta acercarse a la de vacío (7,2 V).',
    'La batería fija la tensión en unos 3,8 V, y el panel le mete toda su corriente. Con el 40 % de carga y 2,6 Ah, tarda unas 8 horas de sol en llenarse.',
    'De noche el panel se comporta como una fila de diodos que descargaría la batería. El **diodo de bloqueo** D1 lo impide a cambio de unos 0,8 V.',
    'Un cargador de verdad lleva además un control que **corta a 4,2 V**: una batería de litio sobrecargada puede arder.',
  ],
  steps: ['Simula el **Punto de operación** y mira la corriente en AM1.', 'En la pestaña **Consumo**, BT1 aparece cargándose, con el tiempo que le falta para llenarse.', 'Cambia la **Luz** de PS1 para simular una tarde nublada.'],
  expected: 'Con pleno sol entran unos **0,2 A** en la batería.',
  variations: [
    {
      text: 'Pon la luz a 0 (de noche): el diodo bloquea y la batería no se descarga por el panel.',
      apply: (p) => withProps(p, 'ps1', { irradiance: 0 }),
      checks: [{ kind: 'reading', label: 'De noche no circula corriente', component: 'am1', range: between(-1e-5, 1e-5) }],
    },
    {
      text: 'Con 250 W/m² (nublado), la corriente baja a la cuarta parte.',
      apply: (p) => withProps(p, 'ps1', { irradiance: 250 }),
      checks: [{ kind: 'reading', label: 'Nublado entran unos 50 mA', component: 'am1', range: between(0.045, 0.055) }],
    },
  ],
  project: practiceProject('cargador-solar', 'Cargador solar', {
    kind: 'analog',
    circuit: new CircuitBuilder()
      .add('ps1', 'power.solar-panel', 0, 0, { voc: 7.2, isc: 0.2, irradiance: 1000 })
      .add('d1', 'semiconductor.diode', 8, 0, { model: '1N4007' })
      .add('am1', 'instrument.ammeter', 16, 0)
      .add('bt1', 'power.battery', 26, 0, { type: 'Li-ion 18650 (3,7 V)', charge: 40 })
      .add('vm1', 'instrument.voltmeter', 40, 0, {}, DOWN)
      .add('gnd', 'power.ground', 0, 8)
      .chain('ps1.+', 'd1.A')
      .chain('d1.K', 'am1.+')
      .chain('am1.-', 'bt1.+', 'vm1.+')
      .chain('ps1.-', 'bt1.-', 'vm1.-')
      .wire('ps1.-', 'gnd.G')
      .build(),
  }),
  checks: [
    { kind: 'reading', label: 'Con pleno sol entran unos 0,2 A', component: 'am1', range: between(0.185, 0.205) },
    { kind: 'reading', label: 'La batería está en unos 3,8 V', component: 'vm1', range: between(3.65, 3.85) },
  ],
};

// ───────────────────────── Regulador de luz con triac ─────────────────────────

/** Segundo ciclo de 60 Hz, ya en régimen. */
const CYCLE = 1 / 60;

export const reguladorTriac: PracticeProject = {
  id: 'regulador-luz-triac',
  level: 'avanzado',
  title: 'Regulador de luz con triac',
  summary: 'Un potenciómetro retrasa el disparo de un triac en cada semiciclo de alterna y así regula el brillo.',
  concepts: ['Triac', 'Control de fase', 'Corriente alterna'],
  explanation: [
    'Un **triac** es un interruptor para corriente alterna. Está abierto hasta que su puerta recibe corriente (5 mA en el MAC97A8) y sigue cerrado hasta que la corriente pasa por cero, 120 veces por segundo.',
    'R2 y RV1 llevan a la puerta una parte de la propia tensión de la fuente. Cuanta más resistencia, más tiene que subir la onda para llegar a los 5 mA: el triac se dispara **más tarde** y los LED lucen durante menos tiempo.',
    'Como la fuente es alterna, hay dos LED en antiparalelo: D1 luce en los semiciclos positivos y D2 en los negativos.',
    'Con solo resistencias el disparo se puede retrasar como mucho hasta el pico de la onda. Los reguladores comerciales añaden un condensador y un diac para llegar casi a apagar la lámpara.',
  ],
  steps: ['El análisis está en **Transitorio** (50 ms, tres ciclos).', 'Simula y mira la tensión en el triac (VM1): sube con la onda y se desploma a menos de 1,5 V en el instante del disparo.', 'Mueve RV1 y vuelve a simular: el disparo se adelanta o se retrasa.'],
  expected: 'Con RV1 al 50 % el triac se dispara unos **2,5 ms** después de cada paso por cero, en los dos sentidos.',
  variations: [
    {
      text: 'Gira RV1 al 90 %: el disparo se retrasa casi 1 ms más y los LED lucen menos.',
      apply: (p) => withProps(p, 'rv1', { position: 90 }),
      checks: [{ kind: 'reading', label: 'Con RV1 al 90 % el triac sigue abierto a los 2,8 ms', component: 'vm1', at: CYCLE + 2.8e-3, range: between(5, 11) }],
    },
    { text: 'Sube R2 a 1000 Ω: la puerta ya no llega a 5 mA y los LED se quedan casi apagados.' },
  ],
  project: practiceProject('regulador-luz-triac', 'Regulador de luz con triac', {
    kind: 'analog',
    circuit: new CircuitBuilder()
      .add('v1', 'power.ac-voltage', 0, 0, { amplitude: 12, frequency: 60 })
      .add('r1', 'passive.resistor', 4, 0, { resistance: 470 })
      .add('d1', 'semiconductor.led', 12, 0, { color: 'rojo' })
      .add('d2', 'semiconductor.led', 18, 7, { color: 'verde' }, { rotation: 180 })
      .add('vm1', 'instrument.voltmeter', 22, 0, {}, DOWN)
      .add('q1', 'semiconductor.triac', 34, 0, { model: 'MAC97A8' }, { rotation: 270, flipped: true })
      .add('r2', 'passive.resistor', 38, 0, { resistance: 220 })
      .add('rv1', 'passive.potentiometer', 50, 0, { resistance: 1000, position: 50 }, { rotation: 270, flipped: true })
      .add('gnd', 'power.ground', 0, 14)
      .chain('v1.+', 'r1.1')
      .chain('r1.2', 'd1.A')
      .wire('d2.K', 'd1.A')
      .wire('d2.A', 'd1.K')
      .chain('d1.K', 'vm1.+', 'q1.MT2', 'r2.1')
      .chain('r2.2', 'rv1.1')
      .wire('rv1.W', 'q1.G', [{ x: 40, y: 3 }, { x: 40, y: 5 }])
      .wire('rv1.2', 'rv1.W', [{ x: 48, y: 6 }])
      .wire('v1.-', 'vm1.-', [{ x: 0, y: 12 }, { x: 22, y: 12 }])
      .wire('vm1.-', 'q1.MT1')
      .wire('v1.-', 'gnd.G')
      .build(),
    simulation: { analysis: 'tran', tran: { step: 20e-6, stop: 0.05 } },
  }),
  checks: [
    { kind: 'reading', label: 'Antes del disparo (1,5 ms) el triac está abierto', component: 'vm1', at: CYCLE + 1.5e-3, range: between(2, 5) },
    { kind: 'reading', label: 'En el pico ya conduce: menos de 1,5 V', component: 'vm1', at: 1.25 * CYCLE, range: between(0.5, 1.5) },
    { kind: 'reading', label: 'En el semiciclo negativo también', component: 'vm1', at: 1.75 * CYCLE, range: between(-1.5, -0.5) },
  ],
};
