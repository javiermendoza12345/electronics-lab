import { CircuitBuilder, withProps, type Range } from '@elab/academy';
import type { GridPoint, SimulationConfig } from '@elab/schema';
import { around, between } from '../tutorials/shared';
import { practiceProject } from './helpers';
import type { PracticeProject } from './model';

/**
 * Instalaciones eléctricas de casas y empresas: 127/220 V a 60 Hz, como en México. Se abren en
 * tiempo real; el transitorio (tres ciclos de la red) sirve para verlas en la gráfica y para
 * comprobarlas también con ngspice.
 */

/** Codos de un cable: x, y, x, y… */
const via = (...xy: number[]): GridPoint[] => Array.from({ length: xy.length / 2 }, (_, i) => ({ x: xy[2 * i] ?? 0, y: xy[2 * i + 1] ?? 0 }));

const MAINS: SimulationConfig = { analysis: 'interactive', tran: { step: 1e-4, stop: 0.05 } };
/** Instante en el que la fase 1 está en su pico, en el tercer ciclo. */
const PEAK = 2.25 / 60;
/** Lectura en el pico de una corriente o tensión eficaz de `rms`. */
const peakOf = (rms: number, percent = 4): Range => around(rms * Math.SQRT2, percent);
/** Potencia completa: alguna décima se queda en los cables. */
const FULL = between(0.9, 1.05);
const NOTHING = between(-0.01, 0.01);

const WARNING = 'Es una simulación para aprender. En una instalación de verdad se trabaja **sin tensión**, comprobándolo con un probador, y la revisa un electricista calificado.';

// ───────────────────────── Foco con apagador ─────────────────────────

export const focoApagador: PracticeProject = {
  id: 'foco-apagador',
  level: 'novato',
  title: 'Foco de casa con su apagador',
  summary: 'El primer circuito de cualquier casa: acometida, termomagnético, apagador y foco a 127 V.',
  concepts: ['Fase y neutro', 'Retorno', 'Corriente alterna'],
  explanation: [
    'De la **acometida** salen la fase (negro), el neutro (gris) y la tierra física (verde). Entre fase y neutro hay 127 V de corriente alterna.',
    'El camino es: fase, **termomagnético**, **apagador**, foco y vuelta por el neutro. El cable que va del apagador al foco se llama **retorno**.',
    'El apagador corta la fase, nunca el neutro. Si cortara el neutro el foco se apagaría igual, pero seguiría con tensión y daría toque al cambiarlo.',
    'La corriente es `I = P / V = 60 W / 127 V ≈ 0,47 A`.',
    WARNING,
  ],
  steps: ['Pulsa **Ejecutar**.', 'Toca el apagador SA1 en el dibujo, o usa la pestaña **Mandos**, para encender el foco.', 'Mira la tensión en MM2 y la corriente en MM1.', 'Abre el termomagnético QF1: el foco se apaga aunque el apagador siga encendido.'],
  expected: 'Con el apagador encendido el foco recibe **127 V** y toma unos **0,47 A**.',
  variations: [
    {
      text: 'Pon el foco de 100 W: la corriente sube a unos 0,79 A.',
      apply: (p) => withProps(withProps(p, 'e1', { power: 100 }), 'sa1', { closed: true }),
      checks: [{ kind: 'reading', label: 'Con 100 W pasan unos 0,79 A eficaces (1,11 A de pico)', component: 'am1', at: PEAK, range: peakOf(100 / 127) }],
    },
    { text: 'Simula el **Transitorio** con el apagador cerrado: verás la onda de 60 Hz, con picos de 180 V.' },
  ],
  project: practiceProject('foco-apagador', 'Foco de casa con su apagador', {
    kind: 'analog',
    simulation: MAINS,
    circuit: new CircuitBuilder()
      .add('ac', 'wiring.service-1ph', 0, 0)
      .add('qf1', 'wiring.breaker-1p', 0, 9, { rating: 15 })
      .add('am1', 'instrument.multimeter', 9, 12, { mode: 'A alterna (RMS)' })
      .add('sa1', 'wiring.switch-1way', 26, 18)
      .add('e1', 'wiring.lamp', 36, 20, { power: 60 })
      .add('vm1', 'instrument.multimeter', 44, 10, { mode: 'V alterna (RMS)' })
      .wire('ac.L', 'qf1.1')
      .wire('qf1.2', 'am1.+', via(0, 18))
      .wire('am1.-', 'sa1.1')
      .wire('sa1.2', 'e1.1', via(36, 18))
      .wire('e1.2', 'ac.N', via(38, 7, 2, 7))
      .wire('vm1.+', 'e1.1', via(44, 18, 36, 18))
      .wire('vm1.-', 'e1.2', via(48, 20))
      .build(),
  }),
  checks: [
    { kind: 'reading', label: 'Con el apagador apagado no pasa corriente', component: 'am1', at: PEAK, range: NOTHING },
    {
      kind: 'arduino',
      label: 'El apagador enciende el foco con 127 V y 0,47 A',
      steps: [{ press: 'sa1', closed: true }, { run: 0.2 }, { expectActuator: 'e1', range: FULL }, { expectReading: 'vm1', range: around(127, 1) }, { expectReading: 'am1', range: around(60 / 127, 2) }, { press: 'sa1', closed: false }, { run: 0.05 }, { run: 0.1 }, { expectActuator: 'e1', range: NOTHING }],
    },
  ],
};

// ───────────────────────── Apagador de escalera ─────────────────────────

export const apagadorEscalera: PracticeProject = {
  id: 'apagador-escalera',
  level: 'basico',
  title: 'Luz de escalera con dos apagadores',
  summary: 'Enciende y apaga el mismo foco desde abajo y desde arriba con dos apagadores de tres vías.',
  concepts: ['Apagador de tres vías', 'Viajeros', 'Función XOR'],
  explanation: [
    'Un apagador de **tres vías** no abre ni cierra: une su terminal **común** con uno u otro de sus dos **viajeros**.',
    'La fase entra al común del primero, los dos viajeros van de un apagador al otro y el común del segundo sale hacia el foco. Solo hay camino cuando los dos eligen el **mismo viajero**.',
    'Por eso cualquier cambio en uno de los dos cambia la luz. En lógica digital es una compuerta **XOR**.',
    WARNING,
  ],
  steps: ['Pulsa **Ejecutar**.', 'Toca SA1 (abajo de la escalera): la luz se enciende.', 'Toca SA2 (arriba): se apaga. Prueba las cuatro combinaciones.'],
  expected: 'La luz cambia **siempre** que tocas cualquiera de los dos apagadores.',
  variations: [
    { text: 'Para mandarla desde un tercer lugar, corta los dos viajeros e intercala un **apagador de cuatro vías**.' },
    {
      text: 'Une la fase a un viajero en vez de al común de SA1 y mira lo que pasa: un apagador solo funciona si el otro está en cierta posición. Es el error más común.',
    },
  ],
  project: practiceProject('apagador-escalera', 'Luz de escalera con dos apagadores', {
    kind: 'analog',
    simulation: MAINS,
    circuit: new CircuitBuilder()
      .add('ac', 'wiring.service-1ph', 0, 0)
      .add('qf1', 'wiring.breaker-1p', 0, 9, { rating: 15 })
      .add('sa1', 'wiring.switch-3way', 6, 18)
      .add('sa2', 'wiring.switch-3way', 24, 18, {}, { rotation: 180 })
      .add('e1', 'wiring.lamp', 30, 20)
      .add('vm1', 'instrument.multimeter', 38, 10, { mode: 'V alterna (RMS)' })
      .wire('ac.L', 'qf1.1')
      .wire('qf1.2', 'sa1.COM', via(0, 18))
      .wire('sa1.1', 'sa2.2')
      .wire('sa1.2', 'sa2.1')
      .wire('sa2.COM', 'e1.1', via(30, 18))
      .wire('e1.2', 'ac.N', via(32, 7, 2, 7))
      .wire('vm1.+', 'e1.1', via(38, 18, 30, 18))
      .wire('vm1.-', 'e1.2', via(42, 20))
      .build(),
  }),
  checks: [
    { kind: 'reading', label: 'Con los dos apagadores abajo no hay tensión en el foco', component: 'vm1', at: PEAK, range: between(-0.1, 0.1) },
    {
      kind: 'arduino',
      label: 'Cada apagador cambia la luz, esté como esté el otro',
      steps: [
        { press: 'sa1', closed: true },
        { run: 0.1 },
        { expectActuator: 'e1', range: FULL },
        { press: 'sa2', closed: true },
        { run: 0.05 },
        { run: 0.1 },
        { expectActuator: 'e1', range: NOTHING },
        { press: 'sa1', closed: false },
        { run: 0.05 },
        { run: 0.1 },
        { expectActuator: 'e1', range: FULL },
        { press: 'sa2', closed: false },
        { run: 0.05 },
        { run: 0.1 },
        { expectActuator: 'e1', range: NOTHING },
      ],
    },
  ],
};

// ───────────────────────── Contactos y sobrecarga ─────────────────────────

export const contactosSobrecarga: PracticeProject = {
  id: 'contactos-sobrecarga',
  level: 'basico',
  title: 'Contactos de la cocina: sobrecarga y cortocircuito',
  summary: 'Tres aparatos en el mismo circuito de 15 A: con dos aguanta poco y con un corto se dispara al instante.',
  concepts: ['Cargas en paralelo', 'Sobrecarga', 'Cortocircuito', 'Termomagnético'],
  explanation: [
    'Los contactos van en **paralelo**: todos reciben 127 V y sus corrientes **se suman** en el cable y en el termomagnético.',
    'El microondas toma 11,6 A y la plancha 9,4 A. Por separado caben en 15 A; juntos son **21 A** y el cable se calentaría de más.',
    'El termomagnético tiene dos disparos: el **térmico**, que tarda más cuanto menor es la sobrecarga, y el **magnético**, que actúa al instante en un cortocircuito.',
    'Un disparo real por sobrecarga tarda de segundos a minutos. Aquí va **diez veces más rápido** para no esperar; se cambia en las propiedades de QF1.',
    WARNING,
  ],
  steps: ['Pulsa **Ejecutar** y enchufa el microondas (TC1).', 'Enchufa también la plancha (TC2) y mira MM1: 21 A. Espera unos segundos.', 'Cuando QF1 se dispare, desenchufa uno y vuelve a cerrarlo.', 'Enchufa TC3, que tiene un cortocircuito: el disparo es inmediato.'],
  expected: 'Con los dos aparatos QF1 se dispara **por sobrecarga** a los pocos segundos; con TC3, **por cortocircuito** al momento.',
  variations: [
    { text: 'Cambia QF1 por uno de 30 A: ya no se dispara, pero el cable del 14 AWG solo aguanta 15 A. Así empiezan muchos incendios.' },
    {
      text: 'Quita la falla de TC3 y enchúfalo: el televisor apenas suma 1 A.',
      apply: (p) => withProps(p, 'tc3', { fault: 'ninguna', plugged: true }),
      checks: [{ kind: 'reading', label: 'El televisor toma algo menos de 1 A eficaz', component: 'am1', at: PEAK, range: peakOf(120 / 127) }],
    },
  ],
  project: practiceProject('contactos-sobrecarga', 'Contactos de la cocina', {
    kind: 'analog',
    simulation: MAINS,
    circuit: new CircuitBuilder()
      .add('ac', 'wiring.service-1ph', 0, 0)
      .add('qf1', 'wiring.breaker-1p', 0, 9, { rating: 15 })
      .add('am1', 'instrument.multimeter', 9, 12, { mode: 'A alterna (RMS)' })
      .add('tc1', 'wiring.outlet', 26, 23, { appliance: 'horno de microondas' })
      .add('tc2', 'wiring.outlet', 38, 23, { appliance: 'plancha' })
      .add('tc3', 'wiring.outlet', 50, 23, { appliance: 'televisor', fault: 'cortocircuito' })
      .wire('ac.L', 'qf1.1')
      .wire('qf1.2', 'am1.+', via(0, 18))
      .wire('am1.-', 'tc1.L', via(26, 18))
      .wire('tc1.L', 'tc2.L', via(26, 18, 38, 18))
      .wire('tc2.L', 'tc3.L', via(38, 18, 50, 18))
      .wire('ac.N', 'tc1.N', via(2, 8, 28, 8))
      .wire('tc1.N', 'tc2.N', via(28, 19, 40, 19))
      .wire('tc2.N', 'tc3.N', via(40, 19, 52, 19))
      .wire('ac.PE', 'tc1.PE', via(4, 7, 30, 7))
      .wire('tc1.PE', 'tc2.PE', via(30, 20, 42, 20))
      .wire('tc2.PE', 'tc3.PE', via(42, 20, 54, 20))
      .build(),
  }),
  checks: [
    { kind: 'reading', label: 'Con todo desenchufado no pasa corriente', component: 'am1', at: PEAK, range: NOTHING },
    { kind: 'arduino', label: 'Un solo aparato no dispara la protección', steps: [{ press: 'tc1', closed: true }, { run: 5 }, { run: 0.1 }, { expectActuator: 'tc1', range: FULL }] },
    {
      kind: 'arduino',
      label: 'Dos aparatos suman 21 A y disparan por sobrecarga; al quitar uno se puede rearmar',
      steps: [
        { press: 'tc1', closed: true },
        { press: 'tc2', closed: true },
        { run: 0.5 },
        { expectReading: 'am1', range: between(20, 22.5) },
        { run: 12 },
        { run: 0.1 },
        { expectActuator: 'tc1', range: NOTHING },
        { press: 'tc2', closed: false },
        { press: 'qf1', closed: true },
        { run: 0.2 },
        { expectActuator: 'tc1', range: FULL },
      ],
    },
    { kind: 'arduino', label: 'El cortocircuito corta al instante', steps: [{ press: 'tc3', closed: true }, { run: 0.05 }, { run: 0.05 }, { expectReading: 'am1', range: NOTHING }] },
  ],
};

// ───────────────────────── Baño con ICFT ─────────────────────────

export const contactoBano: PracticeProject = {
  id: 'contacto-bano-icft',
  level: 'intermedio',
  title: 'Contacto del baño con protección ICFT',
  summary: 'Una fuga de 85 mA por una persona no dispara un termomagnético de 20 A, pero el diferencial corta en centésimas de segundo.',
  concepts: ['Corriente de fuga', 'Interruptor diferencial (ICFT)', 'Tierra física'],
  explanation: [
    'Una persona mojada que toca la fase deja pasar unos `127 V / 1500 Ω ≈ 85 mA`. Es una corriente **peligrosa para la vida**, y para un termomagnético de 20 A no es nada.',
    'El **diferencial** (ICFT, GFCI) compara lo que sale por la fase con lo que vuelve por el neutro. Si faltan más de **5 mA**, es que se van por otro sitio, y corta.',
    'Por eso es obligatorio en contactos de baños, cocinas y exteriores. No mide sobrecargas: siempre va acompañado de su termomagnético.',
    WARNING,
  ],
  steps: ['Pulsa **Ejecutar** y enchufa TC1, un aparato en buen estado: no pasa nada raro.', 'Enchufa TC2: alguien toca la fase. ID1 se dispara y QF1 ni se entera.', 'Desenchufa TC2 y vuelve a cerrar ID1.'],
  expected: 'ID1 se dispara **por fuga a tierra** y deja sin tensión los dos contactos; QF1 sigue cerrado.',
  variations: [
    { text: 'Cambia la falla de TC2 por «fuga por humedad»: el diferencial corta antes de que nadie toque el aparato, porque la fuga vuelve por la tierra física.' },
    {
      text: 'Pon una sensibilidad de 300 mA: el diferencial ya no actúa con 85 mA. Esa sensibilidad protege contra incendios, no a las personas.',
      apply: (p) => withProps(p, 'id1', { sensitivity: '300 mA' }),
      checks: [{ kind: 'arduino', label: 'Con 300 mA el contacto sigue con tensión', steps: [{ press: 'tc2', closed: true }, { run: 0.3 }, { run: 0.1 }, { expectActuator: 'tc2', range: FULL }] }],
    },
  ],
  project: practiceProject('contacto-bano-icft', 'Contacto del baño con ICFT', {
    kind: 'analog',
    simulation: MAINS,
    circuit: new CircuitBuilder()
      .add('ac', 'wiring.service-1ph', 0, 0)
      .add('qf1', 'wiring.breaker-1p', 0, 10, { rating: 20 })
      .add('id1', 'wiring.rcd', 0, 19)
      .add('tc1', 'wiring.outlet', 12, 33, { appliance: 'otro', power: 1000 })
      .add('tc2', 'wiring.outlet', 24, 33, { appliance: 'cargador de celular', fault: 'persona tocando la fase' })
      .add('vm1', 'instrument.multimeter', 34, 16, { mode: 'V alterna (RMS)' })
      .wire('ac.L', 'qf1.1')
      .wire('qf1.2', 'id1.L')
      .wire('ac.N', 'id1.N', via(2, 8, 4, 8, 4, 18, 2, 18))
      .wire('id1.L2', 'tc1.L', via(0, 28, 12, 28))
      .wire('tc1.L', 'tc2.L', via(12, 28, 24, 28))
      .wire('id1.N2', 'tc1.N', via(2, 27, 14, 27))
      .wire('tc1.N', 'tc2.N', via(14, 27, 26, 27))
      .wire('ac.PE', 'tc1.PE', via(4, 7, 16, 7))
      .wire('tc1.PE', 'tc2.PE', via(16, 30, 28, 30))
      .wire('vm1.+', 'tc2.L', via(34, 28, 24, 28))
      .wire('vm1.-', 'tc2.N', via(38, 27, 26, 27))
      .build(),
  }),
  checks: [
    { kind: 'reading', label: 'El contacto tiene 127 V (180 V de pico)', component: 'vm1', at: PEAK, range: peakOf(127) },
    { kind: 'arduino', label: 'Un aparato de 1000 W en buen estado no dispara el diferencial', steps: [{ press: 'tc1', closed: true }, { run: 1 }, { run: 0.1 }, { expectActuator: 'tc1', range: FULL }] },
    { kind: 'arduino', label: 'Con una persona tocando la fase se corta la corriente', steps: [{ press: 'tc2', closed: true }, { run: 0.1 }, { run: 0.1 }, { expectReading: 'vm1', range: between(0, 1) }] },
  ],
};

// ───────────────────────── Casa pequeña ─────────────────────────

export const casaPequena: PracticeProject = {
  id: 'casa-pequena',
  level: 'intermedio',
  title: 'Casa pequeña con centro de carga',
  summary: 'Acometida bifásica, interruptor principal y tres circuitos: alumbrado, contactos y un clima a 220 V.',
  concepts: ['Centro de carga', 'Circuitos derivados', '127 V y 220 V', 'Selectividad'],
  explanation: [
    'A la casa llegan **dos fases** desfasadas 120°. Entre una fase y el neutro hay 127 V; entre las dos, `127 × √3 = 220 V`.',
    'El centro de carga reparte la casa en **circuitos separados**, cada uno con su termomagnético según su cable: 15 A para el alumbrado (14 AWG) y 20 A para los contactos (12 AWG).',
    'El clima va a **220 V** con un interruptor de dos polos, que abre las dos fases a la vez. A más tensión, menos corriente: 2000 W son unos 10 A a 220 V y casi 18 A a 127 V.',
    'Así, una falla en un contacto deja sin corriente los contactos, pero **la luz sigue encendida**.',
    WARNING,
  ],
  steps: ['Pulsa **Ejecutar**, enciende los dos focos con SA1 y SA2 y enchufa el refrigerador (TC1).', 'Enchufa TC2, que tiene un cortocircuito: solo se dispara QF3 y los focos siguen encendidos.', 'Abre el principal QF1: se apaga toda la casa.', 'En la pestaña **Consumo** verás la potencia que da cada fase.'],
  expected: 'Entre las dos fases hay **220 V** para el clima, y una falla en los contactos solo dispara **QF3**.',
  variations: [
    { text: 'Reparte mejor las fases: pasa el alumbrado a la fase 2 y mira en **Consumo** cómo cambia lo que da cada una.' },
    {
      text: 'Conecta el clima entre una fase y el neutro cambiando su tensión nominal a 127 V: funciona igual, pero necesita casi el doble de corriente.',
    },
  ],
  project: practiceProject('casa-pequena', 'Casa pequeña con centro de carga', {
    kind: 'analog',
    simulation: MAINS,
    circuit: new CircuitBuilder()
      .add('ac', 'wiring.service-2ph', 0, 0)
      .add('qf1', 'wiring.breaker-2p', 0, 9, { rating: 50 })
      .add('qf2', 'wiring.breaker-1p', 8, 20, { rating: 15 })
      .add('qf3', 'wiring.breaker-1p', 30, 20, { rating: 20 })
      .add('qf4', 'wiring.breaker-2p', 46, 20, { rating: 20 })
      .add('sa1', 'wiring.switch-1way', 11, 30)
      .add('e1', 'wiring.lamp', 20, 32)
      .add('sa2', 'wiring.switch-1way', 11, 42)
      .add('e2', 'wiring.lamp', 20, 44, { power: 100 })
      .add('tc1', 'wiring.outlet', 30, 32, { appliance: 'refrigerador' })
      .add('tc2', 'wiring.outlet', 30, 44, { appliance: 'lavadora', fault: 'cortocircuito' })
      .add('eq1', 'wiring.appliance', 46, 32, { power: 2000 })
      .add('vm1', 'instrument.multimeter', 56, 10, { mode: 'V alterna (RMS)' })
      .wire('ac.L1', 'qf1.1')
      .wire('ac.L2', 'qf1.3')
      .wire('qf1.2', 'qf2.1', via(0, 17, 8, 17))
      .wire('qf2.1', 'qf4.1', via(8, 17, 46, 17))
      .wire('qf1.4', 'qf3.1', via(2, 18, 30, 18))
      .wire('qf3.1', 'qf4.3', via(30, 18, 48, 18))
      .wire('qf2.2', 'sa1.1', via(8, 30))
      .wire('sa1.1', 'sa2.1', via(8, 30, 8, 42))
      .wire('sa1.2', 'e1.1', via(20, 30))
      .wire('sa2.2', 'e2.1', via(20, 42))
      .wire('ac.N', 'e1.2', via(4, 13, 26, 13, 26, 31, 22, 31))
      .wire('e1.2', 'e2.2', via(22, 31, 26, 31, 26, 43, 22, 43))
      .wire('e1.2', 'tc1.N', via(22, 31, 26, 31, 26, 29, 32, 29))
      .wire('e2.2', 'tc2.N', via(22, 43, 26, 43, 26, 40, 32, 40))
      .wire('qf3.2', 'tc1.L')
      .wire('qf3.2', 'tc2.L', via(30, 28, 27, 28, 27, 41, 30, 41))
      .wire('ac.PE', 'tc1.PE', via(6, 12, 40, 12, 40, 30, 34, 30))
      .wire('tc1.PE', 'tc2.PE', via(34, 30, 40, 30, 40, 42, 34, 42))
      .wire('tc1.PE', 'eq1.PE', via(34, 30, 50, 30))
      .wire('qf4.2', 'eq1.1')
      .wire('qf4.4', 'eq1.2')
      .wire('vm1.+', 'qf4.1', via(56, 17, 46, 17))
      .wire('vm1.-', 'qf4.3', via(60, 18, 48, 18))
      .build(),
  }),
  checks: [
    { kind: 'reading', label: 'Entre las dos fases la onda va adelantada 30° y llega a unos 270 V en ese instante', component: 'vm1', at: PEAK, range: around(220 * Math.SQRT2 * Math.cos(Math.PI / 6), 3) },
    { kind: 'arduino', label: 'Entre fases hay 220 V y el clima trabaja', steps: [{ run: 0.2 }, { expectActuator: 'eq1', range: FULL }, { expectReading: 'vm1', range: around(220, 2) }] },
    {
      kind: 'arduino',
      label: 'El cortocircuito de TC2 deja sin contactos, pero la luz sigue',
      steps: [
        { press: 'sa1', closed: true },
        { press: 'tc1', closed: true },
        { run: 0.2 },
        { expectActuator: 'tc1', range: FULL },
        { press: 'tc2', closed: true },
        { run: 0.1 },
        { run: 0.1 },
        { expectActuator: 'tc1', range: NOTHING },
        { run: 0.1 },
        { expectActuator: 'e1', range: FULL },
      ],
    },
  ],
};

// ───────────────────────── Tablero trifásico ─────────────────────────

export const tableroTrifasico: PracticeProject = {
  id: 'tablero-trifasico',
  level: 'avanzado',
  title: 'Tablero trifásico de un local: reparto de cargas',
  summary: 'Tres circuitos iguales, uno en cada fase: con las cargas equilibradas por el neutro casi no pasa corriente.',
  concepts: ['Sistema trifásico', 'Equilibrio de fases', 'Corriente de neutro'],
  explanation: [
    'A un local o una empresa llegan **tres fases** desfasadas 120°. Las cargas de 127 V se reparten entre ellas en el tablero.',
    'Las tres corrientes vuelven por el **mismo neutro**. Si son iguales, en cada instante suman cero: el neutro no lleva corriente aunque cada fase lleve 11,8 A.',
    'Si se apagan dos circuitos, el neutro lleva toda la corriente del que queda. Por eso **nunca se abre el neutro**: con cargas desiguales, unas recibirían tensión de más y otras de menos.',
    'Al proyectar un tablero se reparten las cargas para que el desequilibrio entre fases sea pequeño: se suele buscar menos de un **5 %**.',
    WARNING,
  ],
  steps: ['Pulsa **Ejecutar**: los tres calefactores están encendidos y MM1, en el neutro, marca casi cero.', 'Desenchufa TC3 y mira MM1; después, también TC2.', 'En la pestaña **Consumo** compara lo que da cada fase.'],
  expected: 'Con las tres cargas el neutro lleva **casi 0 A**; con una o con dos, unos **11,8 A**.',
  variations: [
    {
      text: 'Deja solo la carga de la fase 1: toda su corriente vuelve por el neutro.',
      apply: (p) => withProps(withProps(p, 'tc2', { plugged: false }), 'tc3', { plugged: false }),
      checks: [{ kind: 'reading', label: 'Por el neutro vuelven 11,8 A eficaces', component: 'am1', at: PEAK, range: { min: -11.8 * Math.SQRT2 * 1.04, max: -11.8 * Math.SQRT2 * 0.96 } }],
    },
    { text: 'Cambia el aparato de TC1 por un cargador de celular: calcula la corriente del neutro y compruébala en MM1.' },
  ],
  project: practiceProject('tablero-trifasico', 'Tablero trifásico de un local', {
    kind: 'analog',
    simulation: MAINS,
    circuit: new CircuitBuilder()
      .add('ac', 'wiring.service-3ph', 0, 0)
      .add('qf0', 'wiring.breaker-3p', 0, 9, { rating: 50 })
      .add('qf1', 'wiring.breaker-1p', 18, 22, { rating: 20 })
      .add('qf2', 'wiring.breaker-1p', 32, 22, { rating: 20 })
      .add('qf3', 'wiring.breaker-1p', 46, 22, { rating: 20 })
      .add('tc1', 'wiring.outlet', 18, 34, { appliance: 'calefactor eléctrico', plugged: true })
      .add('tc2', 'wiring.outlet', 32, 34, { appliance: 'calefactor eléctrico', plugged: true })
      .add('tc3', 'wiring.outlet', 46, 34, { appliance: 'calefactor eléctrico', plugged: true })
      .add('am1', 'instrument.multimeter', 4, 24, { mode: 'A alterna (RMS)' })
      .wire('ac.L1', 'qf0.1')
      .wire('ac.L2', 'qf0.3')
      .wire('ac.L3', 'qf0.5')
      .wire('qf0.2', 'qf1.1', via(0, 17, 18, 17))
      .wire('qf0.4', 'qf2.1', via(2, 18, 32, 18))
      .wire('qf0.6', 'qf3.1', via(4, 19, 46, 19))
      .wire('qf1.2', 'tc1.L')
      .wire('qf2.2', 'tc2.L')
      .wire('qf3.2', 'tc3.L')
      .wire('ac.N', 'am1.+', via(6, 7, -4, 7, -4, 32, 4, 32))
      .wire('am1.-', 'tc1.N', via(8, 32, 20, 32))
      .wire('tc1.N', 'tc2.N', via(20, 32, 34, 32))
      .wire('tc2.N', 'tc3.N', via(34, 32, 48, 32))
      .wire('ac.PE', 'tc3.PE', via(8, 8, 54, 8, 54, 31, 50, 31))
      .wire('tc3.PE', 'tc2.PE', via(50, 31, 36, 31))
      .wire('tc2.PE', 'tc1.PE', via(36, 31, 22, 31))
      .build(),
  }),
  checks: [
    { kind: 'reading', label: 'Con las tres cargas iguales el neutro no lleva corriente', component: 'am1', at: PEAK, range: between(-0.05, 0.05) },
    {
      kind: 'arduino',
      label: 'Con dos cargas, o con una, por el neutro pasan 11,8 A',
      steps: [{ run: 0.1 }, { expectReading: 'am1', range: between(0, 0.05) }, { press: 'tc3', closed: false }, { run: 0.1 }, { expectReading: 'am1', range: around(11.8, 3) }, { press: 'tc2', closed: false }, { run: 0.1 }, { expectReading: 'am1', range: around(11.8, 3) }],
    },
  ],
};

// ───────────────────────── Arranque directo de un motor ─────────────────────────

export const arranqueMotor: PracticeProject = {
  id: 'arranque-motor-trifasico',
  level: 'avanzado',
  title: 'Arranque de un motor trifásico con contactor',
  summary: 'Botón verde, botón rojo, contactor enclavado y relé de sobrecarga para un motor de 2 HP a 220 V.',
  concepts: ['Contactor', 'Enclavamiento', 'Relé de sobrecarga', 'Corriente de arranque'],
  explanation: [
    'Hay dos circuitos. El de **fuerza** lleva las tres fases al motor: termomagnético, contactor y relé de sobrecarga. El de **control** decide cuándo se cierra el contactor.',
    'Al pulsar el verde (SB2) la bobina recibe 127 V y el contactor cierra. Su auxiliar **13-14** queda en paralelo con el botón y lo mantiene al soltarlo: es el **enclavamiento**.',
    'El rojo (SB1) y el contacto **95-96** del relé están en serie con la bobina: cualquiera que se abra para el motor. Y si se va la luz, al volver no arranca solo.',
    'Un motor de 2 HP toma `2 × 746 W / (√3 × 220 V × 0,84 × 0,82) ≈ 5,7 A`, pero al arrancar pide unas **seis veces más** durante un instante. El termomagnético se elige para aguantarlo y el relé se ajusta a la corriente nominal.',
    WARNING,
  ],
  steps: ['Pulsa **Ejecutar** y luego el botón verde SB2: el motor arranca y sigue al soltarlo.', 'Mira MM1: el pico del arranque y después unos 5,7 A.', 'Para el motor con SB1.', 'Prueba una avería: detén la simulación, borra el cable de una fase del motor y arráncalo. Zumba sin girar hasta que FR1 se dispara; después se rearma tocándolo.'],
  expected: 'El motor llega a **1740 rpm** y toma unos **5,7 A**; el botón rojo lo para.',
  variations: [
    {
      text: 'Cambia SB2 por un botón NC: el motor arranca solo al dar tensión. Es justo lo que el enclavamiento evita, porque alguien podría tener la mano dentro.',
      apply: (p) => withProps(p, 'sb2', { contact: 'paro (NC)' }),
      checks: [{ kind: 'arduino', label: 'El motor arranca sin que nadie pulse nada', steps: [{ run: 1.5 }, { run: 0.1 }, { expectActuator: 'mt1', range: between(1700, 1741) }] }],
    },
    {
      text: 'Pon un motor de 3 HP sin cambiar el ajuste del relé: a los pocos segundos lo dispara.',
      apply: (p) => withProps(p, 'mt1', { power: 3 }),
      checks: [{ kind: 'arduino', label: 'El relé de sobrecarga suelta el contactor', steps: [{ press: 'sb2', closed: true }, { run: 0.2 }, { press: 'sb2', closed: false }, { run: 25 }, { run: 0.1 }, { expectActuator: 'km1', range: between(0, 0.1) }] }],
    },
  ],
  project: practiceProject('arranque-motor-trifasico', 'Arranque de un motor trifásico', {
    kind: 'analog',
    simulation: MAINS,
    circuit: new CircuitBuilder()
      .add('ac', 'wiring.service-3ph', 0, 0)
      .add('qf1', 'wiring.breaker-3p', 0, 9, { rating: 15 })
      .add('am1', 'instrument.multimeter', -22, 4, { mode: 'A alterna (RMS)' })
      .add('km1', 'wiring.contactor', 0, 18)
      .add('fr1', 'wiring.overload', 0, 28, { setting: 6 })
      .add('mt1', 'wiring.motor-3ph', 0, 39)
      .add('sb1', 'wiring.push-button', 18, 20, { contact: 'paro (NC)' })
      .add('sb2', 'wiring.push-button', 18, 28, { contact: 'arranque (NA)' })
      .add('hl1', 'wiring.pilot-light', -14, 19)
      .wire('ac.L1', 'am1.-', via(-12, 6, -12, 12, -18, 12))
      .wire('am1.+', 'qf1.1', via(-22, 14, -2, 14, -2, 8, 0, 8))
      .wire('ac.L2', 'qf1.3')
      .wire('ac.L3', 'qf1.5')
      .wire('qf1.2', 'km1.1')
      .wire('qf1.4', 'km1.3')
      .wire('qf1.6', 'km1.5')
      .wire('km1.2', 'fr1.1')
      .wire('km1.4', 'fr1.3')
      .wire('km1.6', 'fr1.5')
      .wire('fr1.2', 'mt1.U')
      .wire('fr1.4', 'mt1.V')
      .wire('fr1.6', 'mt1.W')
      .wire('ac.PE', 'mt1.PE', via(8, 8, 24, 8, 24, 38, 6, 38))
      // Control: fase, 95-96, paro, arranque en paralelo con 13-14, bobina y neutro.
      .wire('qf1.2', 'fr1.95', via(0, 16, 13, 16, 13, 27, 7, 27))
      .wire('fr1.96', 'sb1.1', via(7, 36, 15, 36, 15, 19, 18, 19))
      .wire('sb1.2', 'sb2.1')
      .wire('km1.13', 'sb1.2', via(7, 17, 21, 17, 21, 26, 18, 26))
      .wire('sb2.2', 'km1.14', via(18, 35, 12, 35, 12, 26, 7, 26))
      .wire('km1.14', 'km1.A1', via(7, 26, -6, 26, -6, 17, -4, 17))
      .wire('km1.A2', 'ac.N', via(-4, 27, -9, 27, -9, 7, 6, 7))
      .wire('hl1.1', 'km1.A1', via(-14, 17, -4, 17))
      .wire('hl1.2', 'km1.A2', via(-14, 27, -4, 27))
      .build(),
  }),
  checks: [
    { kind: 'reading', label: 'Al dar tensión el motor no arranca solo', component: 'am1', at: PEAK, range: between(-0.02, 0.02) },
    {
      kind: 'arduino',
      label: 'Arranca con el verde, se enclava a 1740 rpm y 5,7 A y para con el rojo',
      steps: [
        { run: 0.1 },
        { press: 'sb2', closed: true },
        { run: 0.05 },
        { expectReading: 'am1', range: between(25, 40) },
        { press: 'sb2', closed: false },
        { run: 1.5 },
        { run: 0.1 },
        { expectActuator: 'mt1', range: between(1700, 1741) },
        { run: 0.1 },
        { expectReading: 'am1', range: around(5.7, 5) },
        { press: 'sb1', closed: true },
        { run: 0.2 },
        { press: 'sb1', closed: false },
        { run: 5 },
        { run: 0.1 },
        { expectActuator: 'mt1', range: between(-20, 20) },
      ],
    },
  ],
};

// ───────────────────────── Inversor de giro ─────────────────────────

export const inversorGiro: PracticeProject = {
  id: 'inversor-giro-motor',
  level: 'experto',
  title: 'Inversor de giro de un motor trifásico',
  summary: 'Dos contactores que cruzan dos fases para que una banda o un portón se mueva en los dos sentidos, con bloqueo eléctrico.',
  concepts: ['Secuencia de fases', 'Bloqueo eléctrico', 'Arranque a dos sentidos'],
  explanation: [
    'El sentido de giro depende del **orden de las fases**. KM1 las conecta en orden y KM2 **cruza la 1 y la 2**: con eso basta para que el motor gire al revés.',
    'Si los dos contactores entraran a la vez habría un **cortocircuito entre fases**. Para impedirlo, la bobina de cada uno pasa por el contacto **21-22** (cerrado en reposo) del otro: es el **bloqueo eléctrico**.',
    'SB2 arranca hacia un lado, SB3 hacia el otro y SB1 para. Para cambiar de sentido primero hay que parar, y conviene esperar a que el motor se detenga.',
    WARNING,
  ],
  steps: ['Pulsa **Ejecutar** y arranca con SB2: el motor gira en un sentido.', 'Sin parar, pulsa SB3: no pasa nada, el bloqueo lo impide.', 'Pulsa SB1, espera a que el motor se frene y pulsa SB3: gira al revés.'],
  expected: 'Con SB2 gira a **1740 rpm** en un sentido y con SB3 a **1740 rpm** en el contrario, nunca los dos a la vez.',
  variations: [
    { text: 'Añade una luz piloto verde en paralelo con la bobina de KM1 y otra amarilla con la de KM2.' },
    { text: 'Quita el bloqueo uniendo SB2 directamente a la bobina de KM1 y SB3 a la de KM2, y pulsa los dos: QF1 se dispara por cortocircuito.' },
  ],
  project: practiceProject('inversor-giro-motor', 'Inversor de giro de un motor trifásico', {
    kind: 'analog',
    simulation: MAINS,
    circuit: new CircuitBuilder()
      .add('ac', 'wiring.service-3ph', 0, 0)
      .add('qf1', 'wiring.breaker-3p', 0, 9, { rating: 15 })
      .add('am1', 'instrument.multimeter', -26, 4, { mode: 'A alterna (RMS)' })
      .add('km1', 'wiring.contactor', 0, 22)
      .add('km2', 'wiring.contactor', 24, 22)
      .add('fr1', 'wiring.overload', 0, 38, { setting: 6 })
      .add('mt1', 'wiring.motor-3ph', 0, 50)
      .add('sb1', 'wiring.push-button', 44, 20, { contact: 'paro (NC)' })
      .add('sb2', 'wiring.push-button', 44, 30, { contact: 'arranque (NA)' })
      .add('sb3', 'wiring.push-button', 58, 30, { contact: 'arranque (NA)' })
      .wire('ac.L1', 'am1.-', via(-14, 6, -14, 12, -22, 12))
      .wire('am1.+', 'qf1.1', via(-26, 14, -2, 14, -2, 8, 0, 8))
      .wire('ac.L2', 'qf1.3')
      .wire('ac.L3', 'qf1.5')
      .wire('qf1.2', 'km1.1')
      .wire('qf1.4', 'km1.3')
      .wire('qf1.6', 'km1.5')
      .wire('qf1.2', 'km2.1', via(0, 17, 24, 17))
      .wire('qf1.4', 'km2.3', via(2, 18, 26, 18))
      .wire('qf1.6', 'km2.5', via(4, 19, 28, 19))
      .wire('km1.2', 'fr1.1')
      .wire('km1.4', 'fr1.3')
      .wire('km1.6', 'fr1.5')
      // Las fases 1 y 2 salen cruzadas de KM2.
      .wire('km2.2', 'fr1.3', via(24, 31, 2, 31))
      .wire('km2.4', 'fr1.1', via(26, 32, 0, 32))
      .wire('km2.6', 'fr1.5', via(28, 33, 4, 33))
      .wire('fr1.2', 'mt1.U')
      .wire('fr1.4', 'mt1.V')
      .wire('fr1.6', 'mt1.W')
      .wire('ac.PE', 'mt1.PE', via(8, 8, 68, 8, 68, 48, 6, 48))
      .wire('qf1.2', 'fr1.95', via(0, 16, 14, 16, 14, 37, 7, 37))
      .wire('fr1.96', 'sb1.1', via(7, 46, 40, 46, 40, 19, 44, 19))
      .wire('sb1.2', 'sb2.1')
      .wire('sb1.2', 'sb3.1', via(44, 27, 58, 27))
      .wire('sb1.2', 'km1.13', via(44, 26, 37, 26, 37, 20, 7, 20))
      .wire('sb1.2', 'km2.13', via(44, 26, 37, 26, 37, 20, 31, 20))
      .wire('sb2.2', 'km1.14', via(44, 36, 38, 36, 38, 30, 7, 30))
      .wire('sb2.2', 'km2.21', via(44, 36, 38, 36, 38, 21, 34, 21))
      .wire('km2.22', 'km1.A1', via(34, 34, -6, 34, -6, 21, -4, 21))
      .wire('sb3.2', 'km2.14', via(58, 40, 36, 40, 36, 29, 31, 29))
      .wire('sb3.2', 'km1.21', via(58, 40, 16, 40, 16, 21, 10, 21))
      .wire('km1.22', 'km2.A1', via(10, 29, 18, 29, 18, 21, 20, 21))
      .wire('km1.A2', 'ac.N', via(-4, 29, -10, 29, -10, 7, 6, 7))
      .wire('km2.A2', 'km1.A2', via(20, 35, -10, 35, -10, 29, -4, 29))
      .build(),
  }),
  checks: [
    { kind: 'reading', label: 'En reposo no pasa corriente', component: 'am1', at: PEAK, range: between(-0.02, 0.02) },
    {
      kind: 'arduino',
      label: 'Gira en los dos sentidos, y el bloqueo impide que entren los dos contactores',
      steps: [
        { press: 'sb2', closed: true },
        { run: 0.1 },
        { press: 'sb2', closed: false },
        { run: 1.2 },
        { press: 'sb3', closed: true },
        { run: 0.1 },
        { press: 'sb3', closed: false },
        { run: 0.1 },
        { expectActuator: 'mt1', range: between(1700, 1741) },
        { press: 'sb1', closed: true },
        { run: 0.1 },
        { press: 'sb1', closed: false },
        { run: 4 },
        { press: 'sb3', closed: true },
        { run: 0.1 },
        { press: 'sb3', closed: false },
        { run: 1.5 },
        { run: 0.1 },
        { expectActuator: 'mt1', range: between(-1741, -1650) },
      ],
    },
  ],
};
