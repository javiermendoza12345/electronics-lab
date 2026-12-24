import {
  GROUND,
  LED_MODELS,
  MnaError,
  R_CLOSED,
  analogKind,
  diodeCurrent,
  elementNodes,
  lowerToAnalog,
  mnaOperatingPoint,
  type AnalogCircuit,
  type AnalogResult,
  type Element,
} from '@elab/analog';
import { BOARDS } from '@elab/arduino';
import { formatEngineering, type ComponentDefinition } from '@elab/component-sdk';
import { buildNetlist, pinKey, type Diagnostic, type Netlist } from '@elab/netlist';
import type { Circuit, CodeUnit, ComponentInstance, SimulationConfig } from '@elab/schema';
import { t } from '../app/i18n';
import { adviseCircuit } from '../stores/advice';
import { boardSpec } from '../stores/boards';
import { wiringMistakes } from '../stores/installation';
import { SKETCH_FILE } from '../stores/programs';
import { LED_VISIBLE_CURRENT } from '../stores/simulation';
import { OPEN_OHMS, conductingEdges, findPath, reach, type Edge } from './paths';
import { readSketch, type SketchUse } from './sketch';

/**
 * Tutor del editor: explica por qué un circuito no hace lo que se espera. No usa ningún
 * servicio ni modelo de lenguaje; son reglas sobre la netlist, el punto de operación (con el
 * motor MNA) y el texto del sketch. Cada hallazgo dice qué pasa, por qué y cómo se arregla.
 *
 * Los hallazgos van en el orden en que conviene arreglarlos: lo que impide simular, lo que
 * dañaría algo, lo que no funciona y, por último, detalles.
 */

export type Severity = 'error' | 'warning' | 'info';

export interface Finding {
  /** Clave estable para React y para las pruebas. */
  readonly id: string;
  readonly severity: Severity;
  /** Piezas implicadas, para señalarlas en el lienzo. */
  readonly components: readonly string[];
  readonly what: string;
  readonly why: string;
  readonly fix: string;
  /** Tutorial de la Academia que lo explica. */
  readonly tutorial?: string;
}

export interface TutorInput {
  /** Circuito con los bloques ya sustituidos. */
  readonly circuit: Circuit;
  readonly analysis: SimulationConfig['analysis'];
  readonly code: readonly CodeUnit[];
  readonly resolve: (typeId: string) => ComponentDefinition | undefined;
  /** Piezas quemadas o fundidas en una simulación anterior. */
  readonly damaged?: ReadonlySet<string>;
}

/** Lo que se sabe de una pieza concreta con el circuito tal como está. */
export interface PieceFacts {
  readonly componentId: string;
  readonly ref: string;
  readonly name: string;
  readonly pins: readonly { readonly pin: string; readonly net: string | null; readonly volts: number | null }[];
  /** Tensión y corriente entre sus dos terminales, cuando tiene sentido. */
  readonly voltage: number | null;
  readonly current: number | null;
  /** true si es una carga (LED, motor, zumbador, relé) y funciona; null si no es una carga. */
  readonly working: boolean | null;
}

export interface TutorReport {
  readonly findings: readonly Finding[];
  readonly pieces: ReadonlyMap<string, PieceFacts>;
}

const ORDER: Readonly<Record<Severity, number>> = { error: 0, warning: 1, info: 2 };
/** Tensión con la que un LED ya se ve (a 1 mA) y corriente de diseño para las sugerencias. */
const DIM_CURRENT = 1e-3;
const DESIGN_CURRENT = 0.01;
/** Por debajo de estas rpm un motor se considera parado. */
const STILL_RPM = 1;
const TIME_VARYING_TYPES = new Set(['semiconductor.timer-555']);

const volts = (v: number): string => formatEngineering(v, 'V', 3);
const amps = (i: number): string => formatEngineering(i, 'A', 3);
const ohms = (r: number): string => formatEngineering(r, 'Ω', 2);

interface Ctx {
  readonly input: TutorInput;
  readonly netlist: Netlist;
  readonly byId: ReadonlyMap<string, ComponentInstance>;
  readonly sketches: ReadonlyMap<string, SketchUse>;
  readonly ref: (componentId: string) => string;
  readonly def: (componentId: string) => ComponentDefinition | undefined;
  readonly net: (componentId: string, pin: string) => string | undefined;
}

export function diagnose(input: TutorInput): TutorReport {
  const { circuit, resolve } = input;
  const none = new Map<string, PieceFacts>();
  if (circuit.components.length === 0) {
    return {
      pieces: none,
      findings: [
        {
          id: 'empty',
          severity: 'info',
          components: [],
          what: t('El circuito está vacío.'),
          why: t('Todavía no hay ninguna pieza que analizar.'),
          fix: t('Coloca una fuente, una carga (por ejemplo una resistencia y un LED) y una tierra, y únelas con cables.'),
          tutorial: 'introduccion-electronica',
        },
      ],
    };
  }

  const netlist = buildNetlist(circuit, { resolve });
  const byId = new Map(circuit.components.map((c) => [c.id, c]));
  // Solo se leen los sketches de Uno y Nano: en las demás placas cualquier pin puede ser salida.
  const sketches = new Map(input.code.flatMap((u) => (u.files[SKETCH_FILE] && byId.get(u.boardComponentId)?.typeId.startsWith('board.arduino') ? [[u.boardComponentId, readSketch(u.files[SKETCH_FILE])] as const] : [])));
  const ctx: Ctx = {
    input,
    netlist,
    byId,
    sketches,
    ref: (id) => byId.get(id)?.ref ?? id,
    def: (id) => resolve(byId.get(id)?.typeId ?? ''),
    net: (id, pin) => netlist.netOfPin.get(pinKey(id, pin)),
  };

  const digital = input.analysis === 'digital';
  const findings: Finding[] = [...structureFindings(ctx), ...(digital ? [] : [...shortedSources(ctx), ...ammetersAcrossSources(ctx), ...installationFindings(ctx)]), ...sketchFindings(ctx)];
  let pieces: ReadonlyMap<string, PieceFacts> = none;
  if (!digital) {
    const electrical = electricalFindings(ctx, findings.some((f) => f.severity === 'error'));
    findings.push(...electrical.findings);
    pieces = electrical.pieces;
  }
  const seen = new Set<string>();
  const unique = findings.filter((f) => !seen.has(f.id) && seen.add(f.id));
  // sort es estable: dentro de cada gravedad se conserva el orden de las reglas.
  return { findings: unique.sort((a, b) => ORDER[a.severity] - ORDER[b.severity]), pieces };
}

// ───────────────────────── Estructura ─────────────────────────

/** Terminales que es normal dejar sin usar: el contacto del relé que no hace falta. */
const SPARE_PINS = new Set(['NC', 'NA', 'NO']);

const SOURCE_KINDS = new Set(['VDC', 'VSIN', 'IDC', 'BATTERY', 'SOLAR', 'MCU', 'FGEN', 'AMANT', 'FMANT', 'SERVICE']);

function structureFindings(ctx: Ctx): Finding[] {
  const out: Finding[] = [];
  const { netlist, input } = ctx;
  const kinds = netlist.components.map((c) => {
    const def = input.resolve(c.typeId);
    return def ? analogKind(def) : undefined;
  });
  const analog = kinds.some((k) => k !== undefined);
  if (input.analysis !== 'digital' && analog && !kinds.some((k) => k !== undefined && (SOURCE_KINDS.has(k) || k === 'SUBCKT'))) {
    out.push({
      id: 'no-source',
      severity: 'error',
      components: [],
      what: t('No hay nada que alimente el circuito.'),
      why: t('Sin una fuente no hay tensión que empuje la corriente, así que todas las lecturas serán cero.'),
      fix: t('Añade una fuente de tensión (o una placa Arduino) y conecta su + y su − al resto del circuito.'),
      tutorial: 'voltaje-corriente-resistencia',
    });
  }

  const floating = new Map<string, string[]>();
  for (const d of netlist.diagnostics) {
    const target = d.targets[0];
    if (d.code === 'FLOATING_PIN' && target?.componentId && target.pinId) {
      const label = ctx.def(target.componentId)?.pins.find((p) => p.id === target.pinId)?.label ?? target.pinId;
      floating.set(target.componentId, [...(floating.get(target.componentId) ?? []), label]);
    } else out.push(diagnosticFinding(ctx, d));
  }
  for (const [id, pins] of floating) {
    // Un contacto de relé o una salida que sobran no son un fallo.
    const needed = pins.filter((label) => !SPARE_PINS.has(label));
    if (needed.length > 0) out.push(floatingFinding(ctx, id, pins.length === ctx.def(id)?.pins.length ? pins : needed));
  }
  const ground = netlist.nets.find((n) => n.isGround);
  const grounds = netlist.components.filter((c) => c.typeId === 'power.ground');
  if (input.analysis !== 'digital' && ground && ground.labels.length === 0 && grounds.length > 0 && ground.pins.every((p) => ctx.byId.get(p.componentId)?.typeId === 'power.ground')) {
    out.push({
      id: 'loose-ground',
      severity: 'warning',
      components: grounds.map((g) => g.id),
      what: t('La tierra está colocada, pero no conectada a nada.'),
      why: t('El circuito sigue sin una referencia de 0 V: las tensiones que marque el simulador no significan nada.'),
      fix: t('Une la pieza «Tierra» al negativo de la fuente con un cable.'),
      tutorial: 'introduccion-electronica',
    });
  }
  return out;
}

function diagnosticFinding(ctx: Ctx, d: Diagnostic): Finding {
  const components = [...new Set(d.targets.flatMap((x) => (x.componentId ? [x.componentId] : [])))];
  const id = `${d.code}:${components.join(',')}:${d.targets[0]?.pinId ?? ''}`;
  const severity = d.severity === 'error' ? 'error' : 'warning';
  if (d.code === 'NO_GROUND') {
    return {
      id: 'no-ground',
      severity,
      components,
      what: t('Falta la tierra (0 V).'),
      why: t('Una tensión siempre se mide respecto a otro punto. Sin una referencia de 0 V el simulador no puede dar valor a ninguna.'),
      fix: t('Coloca la pieza «Tierra» y conéctala al negativo de la fuente.'),
      tutorial: 'introduccion-electronica',
    };
  }
  if (d.code === 'FORBIDDEN_CONNECTION') {
    return {
      id,
      severity,
      components,
      what: t('Dos salidas están unidas: {0}.', { 0: components.map(ctx.ref).join(' + ') }),
      why: t('Cada salida impone su propio nivel. Si una da 1 y la otra 0 se pelean: en un montaje real circula una corriente muy alta y el resultado no está definido.'),
      fix: t('Quita el cable que las une y combina las dos señales con una compuerta (por ejemplo una OR).'),
      tutorial: 'electronica-digital',
    };
  }
  if (d.code === 'UNKNOWN_COMPONENT_TYPE') {
    return {
      id,
      severity,
      components,
      what: t('{0} es una pieza que esta versión no conoce.', { 0: components.map(ctx.ref).join(', ') }),
      why: t('El proyecto usa una pieza más nueva que la aplicación o una pieza propia que no viaja con él.'),
      fix: t('Actualiza la aplicación o sustituye la pieza por otra de la biblioteca.'),
    };
  }
  return { id, severity, components, what: d.message, why: t('El simulador no puede calcular el circuito mientras siga así.'), fix: d.hint ?? t('Corrige la conexión o el valor de la pieza señalada.') };
}

function floatingFinding(ctx: Ctx, id: string, pins: readonly string[]): Finding {
  const def = ctx.def(id);
  const ref = ctx.ref(id);
  const all = def !== undefined && pins.length === def.pins.length;
  const gate = def?.models.digital !== undefined;
  const severity: Severity = all ? 'info' : 'warning';
  if (all) {
    return {
      id: `floating:${id}`,
      severity,
      components: [id],
      what: t('{0} está suelto: ninguno de sus terminales está conectado.', { 0: ref }),
      why: t('Una pieza sin cables no forma parte del circuito y no hace nada.'),
      fix: t('Conéctala con la herramienta Cable (W) o bórrala si no la necesitas.'),
    };
  }
  return {
    id: `floating:${id}`,
    severity,
    components: [id],
    what: pins.length === 1 ? t('A {0} le falta conectar el terminal {1}.', { 0: ref, 1: pins[0] ?? '' }) : t('A {0} le faltan por conectar los terminales {1}.', { 0: ref, 1: pins.join(', ') }),
    why: gate
      ? t('Una entrada lógica al aire no vale ni 0 ni 1, así que la salida tampoco está definida.')
      : t('La corriente necesita un camino cerrado: entra por un terminal y sale por otro. Con uno al aire no circula nada por la pieza.'),
    fix: gate ? t('Lleva esa entrada a otra señal, o fíjala a 0 o a 1 con una entrada lógica.') : t('Une ese terminal al punto que le corresponde. Ojo: que dos cables se crucen en el dibujo no significa que estén unidos.'),
    tutorial: gate ? 'electronica-digital' : 'circuitos-en-serie',
  };
}

/** Pines de alimentación que dan las placas (cada una tiene los suyos). */
const BOARD_SUPPLIES = [['5V', 5], ['VBUS', 5], ['VIN', 5], ['3V3', 3.3]] as const;

/** Fuentes con sus dos bornes en la misma red, y fuentes distintas en paralelo. */
function shortedSources(ctx: Ctx): Finding[] {
  const out: Finding[] = [];
  const seen = new Map<string, { id: string; volts: number }>();
  for (const c of ctx.netlist.components) {
    const board = boardSpec(c.typeId) !== null;
    const cell = c.typeId === 'power.battery' || c.typeId === 'power.solar-panel';
    if (c.typeId !== 'power.dc-voltage' && !cell && !board) continue;
    const pairs = board ? BOARD_SUPPLIES.map(([pin, v]) => ({ p: ctx.net(c.id, pin), n: GROUND, v })) : [{ p: ctx.net(c.id, '+'), n: ctx.net(c.id, '-'), v: Number(c.props['voltage'] ?? 0) }];
    for (const { p, n, v } of pairs) {
      if (p === undefined || n === undefined) continue;
      if (p === n) {
        out.push({
          id: `short:${c.id}`,
          severity: 'error',
          components: [c.id],
          what: t('{0} está en cortocircuito.', { 0: c.ref }),
          why: t('Su + y su − acaban en el mismo punto, así que toda la corriente vuelve por el cable sin pasar por ninguna carga. En un montaje real la fuente se protege o se quema.'),
          fix: t('Busca el cable que une los dos bornes (pulsa la red en la Netlist para verla resaltada) y quítalo.'),
          tutorial: 'voltaje-corriente-resistencia',
        });
        continue;
      }
      // Baterías y paneles tienen resistencia interna: en paralelo con otra fuente se cargan, que es lo normal.
      if (cell) continue;
      const key = p < n ? `${p}|${n}` : `${n}|${p}`;
      const signed = p < n ? v : -v;
      const other = seen.get(key);
      if (other && Math.abs(other.volts - signed) > 1e-6) {
        out.push({
          id: `parallel-sources:${other.id}:${c.id}`,
          severity: 'error',
          components: [other.id, c.id],
          what: t('{0} y {1} están en paralelo con tensiones distintas.', { 0: ctx.ref(other.id), 1: c.ref }),
          why: t('Entre los mismos dos puntos no puede haber dos tensiones a la vez: una fuente intentaría cargar a la otra con una corriente enorme.'),
          fix: t('Deja una sola fuente entre esos puntos o ponlas en serie si querías sumarlas.'),
          tutorial: 'circuitos-en-paralelo',
        });
      }
      seen.set(key, { id: c.id, volts: signed });
    }
  }
  return out;
}

/** Errores de una instalación con los que todo parece funcionar, pero alguien puede recibir un toque. */
function installationFindings(ctx: Ctx): Finding[] {
  return wiringMistakes(ctx.netlist.components, ctx.netlist).map(({ kind, componentId }): Finding => {
    const ref = ctx.ref(componentId);
    const base = { id: `${kind}:${componentId}`, components: [componentId] };
    if (kind === 'switched-neutral') {
      return {
        ...base,
        severity: 'error',
        what: t('{0} corta el neutro en vez de la fase.', { 0: ref }),
        why: t('La carga se apaga, pero sigue unida a la fase: quien cambie el foco o abra el aparato recibe un toque aunque todo parezca apagado.'),
        fix: t('Lleva la fase a {0} y une el neutro directamente a la carga.', { 0: ref }),
      };
    }
    return {
      ...base,
      severity: 'warning',
      what: t('{0} no tiene la tierra física conectada.', { 0: ref }),
      why: t('Si la fase toca la carcasa no hay por dónde vuelva la corriente: ningún interruptor se dispara y la carcasa queda con tensión.'),
      fix: t('Une su terminal de tierra al PE de la acometida o a la barra de tierras.'),
    };
  });
}

/** Un amperímetro tiene resistencia casi nula: en paralelo con una fuente es un cortocircuito. */
function ammetersAcrossSources(ctx: Ctx): Finding[] {
  const isAmmeter = (c: ComponentInstance): boolean => c.typeId === 'instrument.ammeter' || (c.typeId === 'instrument.multimeter' && String(c.props['mode'] ?? '').startsWith('A'));
  const sources = ctx.netlist.components.filter((c) => c.typeId === 'power.dc-voltage' || c.typeId === 'power.battery');
  return ctx.netlist.components.filter(isAmmeter).flatMap((a): Finding[] => {
    const [p, n] = [ctx.net(a.id, '+'), ctx.net(a.id, '-')];
    if (p === undefined || n === undefined || p === n) return [];
    const across = sources.find((s) => [ctx.net(s.id, '+'), ctx.net(s.id, '-')].every((net) => net === p || net === n));
    if (!across) return [];
    return [
      {
        id: `ammeter-parallel:${a.id}`,
        severity: 'error',
        components: [a.id, across.id],
        what: t('El amperímetro {0} está en paralelo con {1}.', { 0: a.ref, 1: across.ref }),
        why: t('Un amperímetro apenas tiene resistencia: conectado entre los bornes de la fuente es un cortocircuito.'),
        fix: t('Ponlo en serie: abre el circuito en un punto y haz que la corriente pase a través de él. Para medir entre dos puntos usa un voltímetro.'),
        tutorial: 'uso-del-multimetro',
      },
    ];
  });
}

// ───────────────────────── Programa de Arduino ─────────────────────────

const IGNORED_NEIGHBOURS = new Set(['instrument.voltmeter', 'instrument.oscilloscope', 'instrument.multimeter', 'board.breadboard']);

function sketchFindings(ctx: Ctx): Finding[] {
  const boards = ctx.netlist.components.filter((c) => boardSpec(c.typeId) !== null);
  const out: Finding[] = [];
  if (boards.length > 0 && ctx.input.analysis !== 'interactive') {
    out.push({
      id: 'not-realtime',
      severity: 'error',
      components: boards.map((b) => b.id),
      what: t('El análisis elegido no ejecuta el programa de la placa.'),
      why: t('Con una placa programable hay que simular a la vez el circuito y el programa, y eso solo lo hace el modo de tiempo real.'),
      fix: t('En el panel de abajo elige el análisis «Tiempo real (Arduino y mandos)» y pulsa Ejecutar.'),
      tutorial: 'arduino',
    });
  }
  for (const b of boards) {
    const use = ctx.sketches.get(b.id);
    if (use) out.push(...boardFindings(ctx, b, use));
  }
  return out;
}

function boardFindings(ctx: Ctx, board: ComponentInstance, use: SketchUse): Finding[] {
  const out: Finding[] = [];
  const pwm = new Set(Object.entries(BOARDS['uno']?.pins ?? {}).flatMap(([pin, spec]) => (spec.pwm ? [pin] : [])));
  const add = (id: string, severity: Severity, what: string, why: string, fix: string, tutorial: string, others: readonly string[] = []): void =>
    void out.push({ id: `${id}:${board.id}`, severity, components: [board.id, ...others], what, why, fix, tutorial });

  /** Piezas (sin contar aparatos de medida) unidas a un pin de la placa. */
  const neighbours = (pin: string): string[] => {
    const net = ctx.netlist.nets.find((n) => n.id === ctx.net(board.id, pin));
    return [...new Set((net?.pins ?? []).map((p) => p.componentId))].filter((id) => id !== board.id && !IGNORED_NEIGHBOURS.has(ctx.byId.get(id)?.typeId ?? ''));
  };

  for (const pin of use.digitalWrites) {
    const mode = use.modes.get(pin);
    if (mode === 'OUTPUT' || (mode === undefined && use.opaque)) continue;
    add(
      `write-input-${pin}`,
      'error',
      t('El programa escribe en {0}, pero no lo ha configurado como salida.', { 0: pin }),
      t('Un pin arranca como entrada. Sin pinMode(…, OUTPUT), digitalWrite solo conecta una resistencia interna de unos 35 kΩ: un LED apenas brilla y un motor no se mueve.'),
      t('Añade en setup(): pinMode({0}, OUTPUT);', { 0: codePin(pin) }),
      'arduino',
      neighbours(pin),
    );
  }
  for (const pin of use.analogWrites) {
    if (pwm.has(pin)) continue;
    add(
      `no-pwm-${pin}`,
      'error',
      t('{0} no tiene PWM y el programa usa analogWrite en él.', { 0: pin }),
      t('En un pin sin PWM, analogWrite solo sabe encender (valor de 128 o más) o apagar: no hay brillos ni velocidades intermedias.'),
      t('Usa uno de los pines con PWM (~): 3, 5, 6, 9, 10 u 11.'),
      'pwm',
      neighbours(pin),
    );
  }
  for (const pin of use.digitalReads) {
    if (use.modes.get(pin) === 'INPUT_PULLUP' || use.modes.get(pin) === 'OUTPUT') continue;
    const near = neighbours(pin);
    const button = near.find((id) => ['electromechanical.pushbutton', 'electromechanical.switch-spst'].includes(ctx.byId.get(id)?.typeId ?? ''));
    if (near.length === 0) {
      add(`read-floating-${pin}`, 'warning', t('El programa lee {0}, pero no hay nada conectado a ese pin.', { 0: pin }), t('Una entrada al aire capta ruido y lee 0 o 1 al azar.'), t('Conecta el sensor o el pulsador a {0}, o cambia el número de pin en el programa.', { 0: pin }), 'arduino');
    } else if (button && near.length === 1) {
      add(
        `no-pullup-${pin}`,
        'warning',
        t('La entrada {0} queda al aire cuando {1} está suelto.', { 0: pin, 1: ctx.ref(button) }),
        t('Al pulsar, el pin queda unido a 0 V o a 5 V; al soltar no queda unido a nada y su lectura es imprevisible.'),
        t('Lo más fácil: conecta el pulsador entre el pin y GND y usa pinMode({0}, INPUT_PULLUP); pulsado se lee LOW.', { 0: codePin(pin) }),
        'arduino',
        [button],
      );
    }
  }
  for (const pin of use.analogReads) {
    if (neighbours(pin).length > 0) continue;
    add(`analog-floating-${pin}`, 'warning', t('El programa lee {0}, pero no hay nada conectado a ese pin.', { 0: pin }), t('Una entrada analógica al aire da un valor sin sentido.'), t('Conecta el sensor o el cursor del potenciómetro a {0}, o cambia el pin en el programa.', { 0: pin }), 'sensores');
  }
  if (use.serialPrint && !use.serialBegin) {
    add('serial-begin', 'error', t('El programa envía texto, pero no abre el puerto serie.'), t('Sin Serial.begin el puerto está apagado y el monitor serie no recibe nada.'), t('Añade en setup(): Serial.begin(9600);'), 'comunicacion-serial');
  }

  // Cables a pines que el programa no menciona, si se entiende el programa entero.
  if (!use.opaque) {
    const used = new Set([...use.modes.keys(), ...use.digitalWrites, ...use.analogWrites, ...use.digitalReads, ...use.analogReads, ...use.otherUses]);
    const io = (ctx.def(board.id)?.pins ?? []).map((p) => p.id).filter((p) => /^[DA]\d+$/.test(p));
    // D0/D1 son el puerto serie y A4/A5 el I2C: los usan las librerías sin nombrarlos.
    const idle = io.filter((p) => !used.has(p) && !['D0', 'D1', 'A4', 'A5'].includes(p) && neighbours(p).length > 0);
    const free = [...used].filter((p) => neighbours(p).length === 0 && p !== 'D13');
    const [wired] = idle;
    if (wired && idle.length <= 3) {
      const hint = free.length > 0 ? t('El programa usa {0}, que no tiene nada conectado: mueve el cable a ese pin o cambia el número en el programa.', { 0: free.join(', ') }) : t('Cambia el número de pin en el programa o mueve el cable al pin que usa.');
      add(`unused-pin-${wired}`, free.length > 0 ? 'warning' : 'info', t('Hay algo conectado a {0}, pero el programa no usa ese pin.', { 0: idle.join(', ') }), t('Un pin que el programa no toca se queda como entrada: no da corriente ni se lee.'), hint, 'arduino', idle.flatMap(neighbours));
    }
  }
  return out;
}

/** Nombre de un pin como se escribe en un sketch: D9 → 9, A0 → A0. */
const codePin = (pin: string): string => pin.replace(/^D/, '');

// ───────────────────────── Análisis eléctrico ─────────────────────────

interface Load {
  readonly componentId: string;
  readonly kind: 'led' | 'motor' | 'buzzer' | 'relay';
  readonly plus: string;
  readonly minus: string;
}

function electricalFindings(ctx: Ctx, blocked: boolean): { findings: Finding[]; pieces: ReadonlyMap<string, PieceFacts> } {
  const hasBoard = ctx.netlist.components.some((c) => boardSpec(c.typeId) !== null);
  // Con una placa los interruptores abiertos quedan como 1 TΩ; sin ella desaparecen. Las dos valen.
  const lowered = lowerToAnalog(ctx.netlist, ctx.input.resolve, { realtime: hasBoard, ...(ctx.input.damaged ? { damaged: ctx.input.damaged } : {}) });
  const known = new Set(ctx.netlist.diagnostics);
  const findings = lowered.diagnostics.filter((d) => !known.has(d) && d.code !== 'EMPTY_CIRCUIT').map((d) => diagnosticFinding(ctx, d));
  const { circuit } = lowered;
  const loads = loadsOf(ctx, circuit);

  let result: AnalogResult | null = null;
  if (lowered.diagnostics.length === 0 && !blocked) {
    try {
      result = mnaOperatingPoint(withPins(circuit, idleDrive(ctx)));
    } catch (e) {
      if (!(e instanceof MnaError)) throw e;
      const f = solverFinding(circuit, e);
      if (f) findings.push(f);
    }
  }
  // Con señales alternas u osciladores, un punto de operación no dice si algo funciona.
  const timeVarying = circuit.elements.some((e) => e.kind === 'V' && (e.sine ?? e.wave ?? e.am ?? e.fm) !== undefined) || ctx.netlist.components.some((c) => TIME_VARYING_TYPES.has(c.typeId)) || isOscillator(circuit);
  // En un oscilador el punto de operación es un equilibrio que nunca se da: solo valen los avisos de un estado estable.
  if (result && !hasBoard && !isOscillator(circuit)) findings.push(...adviceFindings(ctx, circuit, result));
  const working = new Map<string, boolean>();
  for (const load of loads) {
    const driven = hasBoard ? withPins(circuit, driveFor(ctx, circuit, load)) : circuit;
    let why = explainLoad(ctx, driven, load, timeVarying, circuit);
    // Con transistores de por medio no siempre se acierta el nivel: basta con que alguno la haga funcionar.
    if (why && hasBoard && !timeVarying && worksWithSomeLevels(ctx, circuit, load)) why = null;
    if (!timeVarying) working.set(load.componentId, why === null);
    if (why) findings.push(why);
  }
  return { findings, pieces: pieceFacts(ctx, circuit, result, working) };
}

function solverFinding(circuit: AnalogCircuit, e: MnaError): Finding | null {
  if (e.code === 'SINGULAR') {
    const sources = [...new Set(circuit.elements.filter((x) => x.kind === 'V' || x.kind === 'I').map((x) => x.componentId))];
    return {
      id: 'singular',
      severity: 'error',
      components: sources,
      what: t('El circuito no tiene una solución única.'),
      why: t('Suele pasar cuando varias fuentes de tensión (o amperímetros) forman un lazo sin ninguna resistencia, o cuando una fuente de corriente no tiene por dónde volver.'),
      fix: t('Pon una resistencia en ese lazo, quita la fuente repetida o cierra el camino de la fuente de corriente.'),
      tutorial: 'circuitos-en-paralelo',
    };
  }
  // Que el motor rápido no converja no es un fallo del circuito: ngspice puede resolverlo.
  return null;
}

/** Los avisos de daño del simulador, con el formato del tutor. */
function adviceFindings(ctx: Ctx, circuit: AnalogCircuit, result: AnalogResult): Finding[] {
  return adviseCircuit([...ctx.byId.values()], circuit, result)
    .filter((a) => a.severity === 'danger')
    .map((a) => ({
      id: a.id,
      severity: 'error' as const,
      components: [a.componentId],
      what: `${a.title}.`,
      why: a.detail,
      fix: adviceFix(a.id.split(':')[0] ?? ''),
      tutorial: a.tutorial.id,
    }));
}

function adviceFix(rule: string): string {
  switch (rule) {
    case 'led-burn':
      return t('Pon una resistencia en serie con el LED, o sube el valor de la que tiene. Calcúlala con R = (V − Vf) / I, con I de unos 10 mA.');
    case 'resistor-power':
      return t('Sube el valor de la resistencia, baja la tensión o usa una de más potencia.');
    case 'cap-reverse':
      return t('Gira el condensador: la franja (−) va hacia el negativo.');
    default:
      return t('Sigue el camino del + al − de la fuente: tiene que pasar por alguna carga que limite la corriente.');
  }
}

/** Transistores realimentados con condensadores: seguramente un oscilador. */
function isOscillator(circuit: AnalogCircuit): boolean {
  const active = circuit.elements.filter((e) => e.kind === 'Q' || e.kind === 'OA').length;
  const caps = circuit.elements.filter((e) => e.kind === 'C').length;
  return (active >= 2 && caps >= 2) || (caps >= 1 && circuit.elements.some((e) => e.kind === 'OA'));
}

function loadsOf(ctx: Ctx, circuit: AnalogCircuit): Load[] {
  const leds = circuit.elements.flatMap((e): Load[] => (e.kind === 'D' && ctx.byId.get(e.componentId)?.typeId === 'semiconductor.led' ? [{ componentId: e.componentId, kind: 'led', plus: e.a, minus: e.k }] : []));
  // El motor se mide en su f.c.e.m. y el relé en su bobina; para razonar interesan sus bornes.
  const others = (circuit.indicators ?? []).flatMap((i): Load[] => {
    if (i.kind === 'relay') {
      const [a, b] = ctx.net(i.componentId, 'A1') !== undefined ? ['A1', 'A2'] : ['VCC', 'GND'];
      const [plus, minus] = [ctx.net(i.componentId, a), ctx.net(i.componentId, b)];
      return plus === undefined || minus === undefined ? [] : [{ componentId: i.componentId, kind: 'relay', plus, minus }];
    }
    // Las cargas de alterna no se juzgan con un punto de operación: sus errores los busca installationFindings.
    if (i.kind === 'load' || i.kind === 'motor3' || i.kind === 'contactor') return [];
    if (i.kind !== 'motor') return [{ componentId: i.componentId, kind: i.kind, plus: i.plus, minus: i.minus }];
    const plus = ctx.net(i.componentId, '+');
    return plus === undefined ? [] : [{ componentId: i.componentId, kind: 'motor', plus, minus: i.minus }];
  });
  return [...leds, ...others];
}

// ── Pines de la placa: se sustituyen por el nivel con el que la carga debería funcionar ──

type Drive = 'high' | 'low' | 'input';

/** Cambia cada pin por su equivalente eléctrico con el nivel indicado. */
function withPins(circuit: AnalogCircuit, drive: (e: Extract<Element, { kind: 'P' }>) => Drive): AnalogCircuit {
  if (!circuit.elements.some((e) => e.kind === 'P')) return circuit;
  const nodes = [...circuit.nodes];
  const boards = new Map((circuit.mcus ?? []).map((m) => [m.componentId, BOARDS[m.board]?.electrical]));
  const elements = circuit.elements.flatMap((e): Element[] => {
    if (e.kind !== 'P') return [e];
    const electrical = boards.get(e.componentId);
    if (!electrical) return [];
    const level = drive(e);
    if (level === 'input') return [];
    const base = { componentId: e.componentId, part: e.pin };
    if (level === 'low') return [{ ...base, kind: 'R', name: `${e.name}_r`, a: e.node, b: GROUND, value: electrical.outputOhms }];
    const inner = `${e.name}~vcc`;
    nodes.push(inner);
    return [
      { ...base, kind: 'V', name: `${e.name}_v`, p: inner, n: GROUND, dc: electrical.vcc },
      { ...base, kind: 'R', name: `${e.name}_r`, a: inner, b: e.node, value: electrical.outputOhms },
    ];
  });
  return { ...circuit, nodes, elements };
}

/** Pines que el programa usa como salida. Si no se entiende el programa, cualquiera puede serlo. */
function isOutput(ctx: Ctx, boardId: string, pin: string): boolean {
  const use = ctx.sketches.get(boardId);
  if (!use || use.opaque) return true;
  return use.modes.get(pin) === 'OUTPUT' || use.digitalWrites.has(pin) || use.analogWrites.has(pin) || use.otherUses.has(pin);
}

/** Máximo de salidas con las que se prueban todas las combinaciones de niveles. */
const MAX_COMBINED_PINS = 5;

function worksWithSomeLevels(ctx: Ctx, circuit: AnalogCircuit, load: Load): boolean {
  const attached = new Map<string, number>();
  for (const e of circuit.elements) for (const n of e.kind === 'P' ? [] : elementNodes(e)) attached.set(n, (attached.get(n) ?? 0) + 1);
  const outputs = circuit.elements.filter((e) => e.kind === 'P' && attached.has(e.node) && isOutput(ctx, e.componentId, e.pin)).map((e) => e.name);
  if (outputs.length === 0 || outputs.length > MAX_COMBINED_PINS) return false;
  for (let bits = 0; bits < 2 ** outputs.length; bits++) {
    const driven = withPins(circuit, (e) => {
      const i = outputs.indexOf(e.name);
      if (i < 0) return 'input';
      return (bits >> i) & 1 ? 'high' : 'low';
    });
    const r = solve(driven);
    if (r && loadWorks(driven, r, load, loadCurrent(driven, r, load))) return true;
  }
  return false;
}

const idleDrive =
  (ctx: Ctx) =>
  (e: Extract<Element, { kind: 'P' }>): Drive =>
    isOutput(ctx, e.componentId, e.pin) && ctx.sketches.has(e.componentId) ? 'low' : 'input';

/** Nivel de cada salida para encender una carga: alto en el lado del +, bajo en el del −. */
function driveFor(ctx: Ctx, circuit: AnalogCircuit, load: Load): (e: Extract<Element, { kind: 'P' }>) => Drive {
  const edges = conductingEdges(circuit).filter((e) => e.componentId !== load.componentId && e.element?.kind !== 'P' && e.element?.kind !== 'V');
  const low = reach(edges.filter((e) => e.element?.kind !== 'Q' && e.element?.kind !== 'M'), load.minus);
  return (e) => {
    if (!isOutput(ctx, e.componentId, e.pin)) return 'input';
    // El lado del − solo cuenta si no es la masa: ahí un pin en bajo absorbe la corriente.
    return load.minus !== GROUND && !low.has(GROUND) && low.has(e.node) ? 'low' : 'high';
  };
}

// ── Por qué no funciona una carga ──

const LOAD_TEXT = {
  led: () => t('no se enciende'),
  motor: () => t('no gira'),
  buzzer: () => t('no suena'),
  relay: () => t('no se activa'),
} as const;

const LOAD_TUTORIAL = { led: 'leds', motor: 'actuadores', buzzer: 'actuadores', relay: 'actuadores' } as const;

function explainLoad(ctx: Ctx, circuit: AnalogCircuit, load: Load, timeVarying: boolean, original: AnalogCircuit): Finding | null {
  const ref = ctx.ref(load.componentId);
  const what = `${ref} ${LOAD_TEXT[load.kind]()}.`;
  const finding = (rule: string, severity: Severity, why: string, fix: string, others: readonly string[] = [], tutorial: string = LOAD_TUTORIAL[load.kind]): Finding => ({
    id: `${rule}:${load.componentId}`,
    severity,
    components: [load.componentId, ...others.filter((id) => id !== load.componentId)],
    what,
    why,
    fix,
    tutorial,
  });

  if (load.plus === load.minus) {
    return finding('bypassed', 'error', t('Sus dos terminales están unidos por cables, así que la corriente pasa por el cable y no por la pieza.'), t('Quita el cable que une un lado con el otro.'), [], 'circuitos-en-paralelo');
  }
  // Si le falta un cable ya lo dice su propio hallazgo de terminal suelto.
  if (ctx.netlist.diagnostics.some((d) => d.code === 'FLOATING_PIN' && d.targets.some((x) => x.componentId === load.componentId && !RELAY_CONTACTS.has(x.pinId ?? '')))) return null;

  // Lo que está en paralelo con la carga (el diodo de protección de un motor) no la alimenta.
  const parallel = (e: Edge): boolean => e.element?.kind !== 'V' && e.element?.kind !== 'I' && ((e.a === load.minus && e.b === load.plus) || (e.a === load.plus && e.b === load.minus));
  const rest = conductingEdges(circuit).filter((e) => e.componentId !== load.componentId && !parallel(e));
  // Una bobina conduce en los dos sentidos.
  const path = findPath(rest, load.minus, load.plus) ?? (load.kind === 'relay' ? findPath(rest, load.plus, load.minus) : null);
  if (!path) return openLoop(ctx, circuit, original, load, rest, finding);
  if (timeVarying) return null;

  // Equivalente de Thévenin visto desde la carga: lo que habría en sus terminales sin ella.
  const loaded = solve(circuit);
  const open = solve({ ...circuit, elements: circuit.elements.filter((e) => e.componentId !== load.componentId) });
  if (!loaded || !open) return null;
  const across = (r: AnalogResult): number => at(r, load.plus) - at(r, load.minus);
  const [voc, v] = [across(open), across(loaded)];
  const current = loadCurrent(circuit, loaded, load);
  if (loadWorks(circuit, loaded, load, current)) return null;

  const pressed = switchesThatFix(ctx, circuit, load);
  if (pressed) return openSwitch(ctx, pressed, finding);
  const contact = path.map((e) => openContact(ctx, loaded, e)).find((x) => x !== null);
  if (contact) return finding('relay-contact', 'info', contact.why, contact.fix, [contact.componentId]);
  if (load.kind === 'relay' && ctx.net(load.componentId, 'IN') !== undefined && voc > 1) {
    const input = at(loaded, ctx.net(load.componentId, 'IN') ?? GROUND);
    return finding('relay-input', 'warning', t('El módulo tiene alimentación, pero su entrada IN está a {0} y se activa con un nivel alto.', { 0: volts(input) }), t('Lleva IN a una salida que se ponga a 5 V.'));
  }
  if (load.kind === 'relay' && voc < -0.5) {
    return finding('reversed', 'error', t('Su bobina está conectada al revés: A1 recibe {0} menos que A2, y en este simulador A1 es el positivo.', { 0: volts(-voc) }), t('Intercambia los cables de A1 y A2.'));
  }

  const off = path.map((e) => offTransistor(ctx, loaded, e)).find((x) => x !== null);
  if (off) return finding('transistor-off', 'warning', off.why, off.fix, [off.componentId], 'transistores');

  const weak = path.map((e) => weakTransistor(ctx, circuit, loaded, load, e)).find((x) => x !== null);
  if (weak) return finding('transistor-weak', 'warning', weak.why, weak.fix, [weak.componentId], 'transistores');

  if (load.kind === 'led') {
    const vf = forwardVoltage(ctx, load.componentId);
    if (voc < -0.5) return finding('reversed', 'error', t('Está al revés: el cátodo (−) recibe {0} más que el ánodo (+), y un diodo solo conduce del ánodo al cátodo.', { 0: volts(-voc) }), t('Gíralo o intercambia sus cables: el ánodo (A, la patilla larga) va hacia el positivo.'));
    if (voc > 0.1 && voc < vf - 0.15) {
      return finding('low-voltage', 'error', t('Le llegan como mucho {0} y un LED de este color necesita unos {1} para conducir.', { 0: volts(voc), 1: volts(vf) }), t('Sube la tensión de la fuente, quita algún LED en serie o elige un color con menos tensión directa (el rojo es el que menos necesita).'));
    }
    if (voc >= vf - 0.15 && voc > 0.1) {
      const r = Math.max(0, (voc - vf) / DESIGN_CURRENT);
      const total = current > 0 ? (voc - v) / current : Number.POSITIVE_INFINITY;
      const dim = current >= LED_VISIBLE_CURRENT;
      const low = finding(
        'low-current',
        dim ? 'info' : 'warning',
        t('Solo le llegan {0}: en su camino hay unos {1} de resistencia, demasiados. Un LED se ve bien a partir de unos pocos miliamperios.', { 0: amps(current), 1: ohms(total) }),
        t('Baja la resistencia en serie. Para unos 10 mA harían falta unos {0}.', { 0: ohms(r) }),
        path.filter((e) => e.element?.kind === 'R').map((e) => e.componentId),
      );
      return dim ? { ...low, what: t('{0} brilla muy poco.', { 0: ref }) } : low;
    }
  }
  if (Math.abs(voc) <= 0.1) {
    return finding('no-voltage', 'error', t('Sus dos terminales están a la misma tensión ({0} y {1}), y sin diferencia de tensión no circula corriente.', { 0: volts(at(loaded, load.plus)), 1: volts(at(loaded, load.minus)) }), t('Comprueba que un lado llega al + de la fuente y el otro al −, y no los dos al mismo.'));
  }
  if (load.kind === 'led') return null;
  return finding(
    'weak-drive',
    'warning',
    t('Sin él habría {0} en sus terminales, pero al conectarlo la tensión cae a {1}: lo que lo alimenta tiene demasiada resistencia para la corriente que pide.', { 0: volts(voc), 1: volts(v) }),
    ctx.netlist.components.some((c) => boardSpec(c.typeId) !== null)
      ? t('Un pin de la placa da como mucho entre 12 y 40 mA. Usa un transistor: el pin controla la base o la puerta y la carga se alimenta de la fuente.')
      : t('Quita o reduce la resistencia en serie, o usa una fuente de más tensión.'),
    path.filter((e) => e.element?.kind === 'R').map((e) => e.componentId),
  );
}

/** Contactos del relé: que alguno quede sin conectar no afecta a la bobina. */
const RELAY_CONTACTS = new Set(['COM', 'NO', 'NC']);

const OPEN_SWITCH_KINDS = new Set(['SW', 'BTN']);

/** Interruptores o pulsadores abiertos que, cerrados, harían funcionar la carga: uno solo si basta. */
function switchesThatFix(ctx: Ctx, circuit: AnalogCircuit, load: Load): string[] | null {
  const bridges = ctx.netlist.components.flatMap((c): Extract<Element, { kind: 'R' }>[] => {
    const def = ctx.def(c.id);
    const [a, b] = [ctx.net(c.id, '1'), ctx.net(c.id, '2')];
    if (!def || !OPEN_SWITCH_KINDS.has(analogKind(def) ?? '') || a === undefined || b === undefined || a === b) return [];
    // Los cerrados ya conducen: puentearlos no cambia nada.
    if (circuit.elements.some((e) => e.kind === 'R' && e.componentId === c.id && e.value < OPEN_OHMS)) return [];
    return [{ kind: 'R', name: `R_${c.id}_tutor`, componentId: c.id, a, b, value: R_CLOSED }];
  });
  const known = new Set(circuit.nodes);
  const works = (extra: readonly Element[]): boolean => {
    const closed = { ...circuit, nodes: [...circuit.nodes, ...new Set(extra.flatMap((e) => elementNodes(e)).filter((n) => n !== GROUND && !known.has(n)))], elements: [...circuit.elements, ...extra] };
    const r = solve(closed);
    return r !== null && loadWorks(closed, r, load, loadCurrent(closed, r, load));
  };
  const single = bridges.find((b) => works([b]));
  if (single) return [single.componentId];
  return bridges.length > 1 && works(bridges) ? bridges.map((b) => b.componentId) : null;
}

function openSwitch(ctx: Ctx, ids: readonly string[], finding: MakeFinding): Finding {
  return finding(
    'open-switch',
    'info',
    t('{0} está abierto y corta el paso de la corriente. Es lo normal si aún no lo has accionado.', { 0: ids.map(ctx.ref).join(', ') }),
    t('Ciérralo: activa su propiedad «Cerrado» o, en tiempo real, púlsalo sobre el lienzo.'),
    ids,
    'circuitos-en-serie',
  );
}

type MakeFinding = (rule: string, severity: Severity, why: string, fix: string, others?: readonly string[], tutorial?: string) => Finding;

/** No hay camino cerrado: busca qué lo corta probando a cerrar cada obstáculo posible. */
function openLoop(ctx: Ctx, circuit: AnalogCircuit, original: AnalogCircuit, load: Load, rest: readonly Edge[], finding: MakeFinding): Finding {
  const between = (id: string, a: string, b: string): Edge[] => {
    const [x, y] = [ctx.net(id, a), ctx.net(id, b)];
    return x !== undefined && y !== undefined && id !== load.componentId ? [{ a: x, b: y, componentId: id }] : [];
  };
  const pieces = ctx.netlist.components;
  const ofKind = (...kinds: string[]): ComponentInstance[] =>
    pieces.filter((c) => {
      const def = ctx.input.resolve(c.typeId);
      return def !== undefined && kinds.includes(analogKind(def) ?? '');
    });
  const refs = (ids: readonly string[]): string => ids.map(ctx.ref).join(', ');
  const attempt = (extra: readonly Edge[]): string[] | null => {
    const path = findPath([...rest, ...extra], load.minus, load.plus);
    if (!path) return null;
    return [...new Set(path.filter((e) => extra.includes(e)).map((e) => e.componentId))];
  };

  const damaged = [...(ctx.input.damaged ?? [])].flatMap((id) => {
    const pins = ctx.def(id)?.pins ?? [];
    return pins.length === 2 ? between(id, pins[0]?.id ?? '', pins[1]?.id ?? '') : [];
  });
  const burnt = attempt(damaged);
  if (burnt) return finding('broken-part', 'error', t('{0} se dañó en una simulación anterior y ha dejado el camino abierto.', { 0: refs(burnt) }), t('Corrige lo que lo dañó y pulsa «Cambiar pieza» en los resultados.'), burnt);

  const switches = ofKind('SW', 'BTN').flatMap((c) => between(c.id, '1', '2'));
  const open = attempt(switches);
  if (open) return openSwitch(ctx, open, finding);

  // Pines de la placa que el programa no pone como salida: ni dan ni absorben corriente.
  const idle = original.elements.flatMap((e): (Edge & { readonly pin: string })[] => (e.kind === 'P' && !isOutput(ctx, e.componentId, e.pin) ? [{ a: e.node, b: GROUND, componentId: e.componentId, pin: e.pin }] : []));
  const throughPins = findPath([...rest, ...switches, ...idle], load.minus, load.plus);
  if (throughPins) {
    const used = idle.filter((e) => throughPins.includes(e));
    const pins = used.map((e) => e.pin).join(', ');
    return finding(
      'idle-pin',
      'error',
      t('Depende de {0}, y el programa no usa ese pin como salida: se queda como entrada y no da corriente.', { 0: pins }),
      t('Cambia el número de pin en el programa para que use {0}, o mueve el cable al pin que ya usa.', { 0: pins }),
      used.map((e) => e.componentId),
      'arduino',
    );
  }

  const reversed = rest.filter((e) => e.oneWay).map((e): Edge => ({ a: e.b, b: e.a, componentId: e.componentId }));
  const blocked = attempt([...switches, ...reversed]);
  if (blocked) {
    const diodes = blocked.filter((id) => reversed.some((e) => e.componentId === id));
    const self = findPath(rest, load.plus, load.minus) !== null && load.kind === 'led';
    // Si el lazo cierra en el sentido contrario, el que está al revés es el propio LED.
    if (self) return finding('reversed', 'error', t('Está al revés respecto a los demás diodos de su camino: un diodo solo conduce del ánodo al cátodo.'), t('Gíralo o intercambia sus cables: el ánodo (A, la patilla larga) va hacia el positivo.'));
    return finding('blocked-by-diode', 'error', t('{0} está en su camino y al revés: un diodo solo deja pasar la corriente del ánodo al cátodo.', { 0: refs(diodes) }), t('Gira {0}.', { 0: refs(diodes) }), diodes, 'diodos');
  }

  const meters = [...ofKind('VM'), ...pieces.filter((c) => c.typeId === 'instrument.multimeter')].flatMap((c) => between(c.id, '+', '-'));
  const series = attempt([...switches, ...meters]);
  if (series) {
    return finding('voltmeter-series', 'error', t('{0} está en serie con él, y un voltímetro casi no deja pasar corriente.', { 0: refs(series) }), t('Conéctalo en paralelo: una punta a cada lado de lo que quieras medir, sin cortar el circuito.'), series, 'uso-del-multimetro');
  }

  const caps = circuit.elements.flatMap((e): Edge[] => (e.kind === 'C' ? [{ a: e.a, b: e.b, componentId: e.componentId }] : []));
  const dc = attempt([...switches, ...caps]);
  if (dc) return finding('blocked-by-capacitor', 'warning', t('{0} está en serie en su camino, y un condensador cargado no deja pasar la corriente continua.', { 0: refs(dc) }), t('Quítalo del camino, o usa una señal que varíe si lo que quieres es acoplar alterna.'), dc, 'capacitores');

  // Camino cortado: la pista es el cabo suelto que se alcanza desde la carga.
  const reachable = new Set([...reach(rest, load.plus), ...reach(rest, load.minus)]);
  const loose = ctx.netlist.diagnostics.flatMap((d) => (d.code === 'FLOATING_PIN' ? d.targets : [])).filter((x) => {
    const pins = ctx.def(x.componentId ?? '')?.pins ?? [];
    return pins.some((p) => reachable.has(ctx.net(x.componentId ?? '', p.id) ?? '')) && !IGNORED_NEIGHBOURS.has(ctx.byId.get(x.componentId ?? '')?.typeId ?? '');
  });
  const ends = [...new Set(loose.map((x) => x.componentId ?? ''))];
  if (ends.length > 0) {
    return finding('broken-path', 'error', t('Su camino está cortado en {0}, que tiene un terminal sin conectar: la corriente no puede volver a la fuente.', { 0: refs(ends) }), t('Conecta el terminal suelto de {0} para cerrar el circuito.', { 0: refs(ends) }), ends, 'circuitos-en-serie');
  }
  return finding('open-loop', 'error', t('No hay un camino cerrado que salga del + de la fuente, pase por él y vuelva al −.'), t('Sigue los cables desde cada uno de sus terminales: uno tiene que acabar en el + de la fuente y el otro en el − (o en tierra).'), [], 'circuitos-en-serie');
}

function solve(circuit: AnalogCircuit): AnalogResult | null {
  try {
    return mnaOperatingPoint(circuit);
  } catch (e) {
    if (e instanceof MnaError) return null;
    throw e;
  }
}

const at = (r: AnalogResult, net: string): number => (net === GROUND ? 0 : (r.voltages[net]?.[0] ?? 0));

function loadCurrent(circuit: AnalogCircuit, r: AnalogResult, load: Load): number {
  const led = circuit.elements.find((e) => e.kind === 'D' && e.componentId === load.componentId);
  if (load.kind === 'led' && led?.kind === 'D') return diodeCurrent(led.model, at(r, load.plus) - at(r, load.minus));
  return 0;
}

function loadWorks(circuit: AnalogCircuit, r: AnalogResult, load: Load, current: number): boolean {
  if (load.kind === 'led') return current >= DIM_CURRENT;
  const ind = circuit.indicators?.find((i) => i.componentId === load.componentId);
  if (!ind) return true;
  const v = Math.abs(at(r, ind.plus) - at(r, ind.minus));
  if (ind.kind === 'motor') return (v / ind.ke) * (30 / Math.PI) > STILL_RPM;
  // El contacto del relé cambia con A1 positivo respecto a A2.
  if (ind.kind === 'relay') return (at(r, ind.plus) - at(r, ind.minus)) / ind.ohms >= ind.pickup;
  return ind.kind !== 'buzzer' || v >= ind.minVoltage;
}

/** Tensión directa típica de un LED a la corriente de diseño. */
function forwardVoltage(ctx: Ctx, id: string): number {
  const model = LED_MODELS[String(ctx.byId.get(id)?.props['color'] ?? 'rojo')] ?? LED_MODELS['rojo'];
  if (!model) return 1.8;
  let [lo, hi] = [0, 5];
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (diodeCurrent(model, mid) > DESIGN_CURRENT) hi = mid;
    else lo = mid;
  }
  return hi;
}

/** Si el tramo es un transistor en corte, por qué lo está. */
function offTransistor(ctx: Ctx, r: AnalogResult, edge: Edge): { componentId: string; why: string; fix: string } | null {
  const e = edge.element;
  if (e?.kind === 'Q') {
    const vbe = (at(r, e.b) - at(r, e.e)) * (e.model.polarity === 'npn' ? 1 : -1);
    if (vbe >= 0.5) return null;
    return {
      componentId: e.componentId,
      why: t('{0} está en corte y no deja pasar corriente: entre su base y su emisor hay {1} y necesita unos 0,6 V.', { 0: ctx.ref(e.componentId), 1: volts(vbe) }),
      fix: e.model.polarity === 'npn' ? t('Lleva la base a una tensión positiva a través de una resistencia (de 1 kΩ a 10 kΩ).') : t('Es un PNP: conduce cuando la base está unos 0,6 V por debajo del emisor. Llévala hacia 0 V a través de una resistencia.'),
    };
  }
  if (e?.kind === 'M') {
    const sign = e.model.polarity === 'nmos' ? 1 : -1;
    const vgs = (at(r, e.g) - at(r, e.s)) * sign;
    const threshold = Math.abs(e.model.vto);
    if (vgs > threshold) return null;
    return {
      componentId: e.componentId,
      why: t('{0} está en corte: entre su puerta y su fuente hay {1} y empieza a conducir a partir de {2}.', { 0: ctx.ref(e.componentId), 1: volts(vgs), 2: volts(threshold) }),
      fix: e.model.polarity === 'nmos' ? t('Sube la tensión de la puerta. Si la dejas al aire no conduce: necesita una señal o una resistencia que la fije.') : t('Es de canal P: baja la tensión de la puerta respecto a la fuente.'),
    };
  }
  return null;
}

/** Si el tramo es el contacto abierto de un relé, por qué lo está. */
function openContact(ctx: Ctx, r: AnalogResult, edge: Edge): { componentId: string; why: string; fix: string } | null {
  const e = edge.element;
  if (e?.kind !== 'G' || ctx.net(e.componentId, 'COM') === undefined) return null;
  const active = at(r, e.cp) - at(r, e.cn) >= e.vth;
  const normallyOpen = e.width > 0;
  if (active === normallyOpen) return null;
  const ref = ctx.ref(e.componentId);
  return normallyOpen
    ? { componentId: e.componentId, why: t('Recibe la corriente por el contacto NA de {0}, que está abierto porque el relé no se activa.', { 0: ref }), fix: t('Consigue primero que se active {0}: su bobina necesita la tensión nominal.', { 0: ref }) }
    : { componentId: e.componentId, why: t('Recibe la corriente por el contacto NC de {0}, que se abre cuando el relé se activa.', { 0: ref }), fix: t('Si quieres que funcione con {0} activado, pasa el cable del contacto NC al NA.', { 0: ref }) };
}

/** Si el tramo es un transistor que conduce a medias y esa es la causa, qué le falta. */
function weakTransistor(ctx: Ctx, circuit: AnalogCircuit, r: AnalogResult, load: Load, edge: Edge): { componentId: string; why: string; fix: string } | null {
  const e = edge.element;
  if (e?.kind !== 'Q' && e?.kind !== 'M') return null;
  const [a, b] = e.kind === 'Q' ? [e.c, e.e] : [e.d, e.s];
  // Se comprueba la causa: con el transistor conduciendo del todo, ¿funcionaría la carga?
  const saturated: AnalogCircuit = { ...circuit, elements: [...circuit.elements, { kind: 'R', name: `${e.name}_tutor`, componentId: e.componentId, a, b, value: 1 }] };
  const fixed = solve(saturated);
  if (!fixed || !loadWorks(saturated, fixed, load, loadCurrent(saturated, fixed, load))) return null;
  const vars = { 0: ctx.ref(e.componentId), 1: volts(Math.abs(at(r, a) - at(r, b))) };
  return e.kind === 'Q'
    ? { componentId: e.componentId, why: t('{0} conduce, pero no del todo: entre su colector y su emisor se quedan {1}, que le faltan a la carga. A la base le llega poca corriente.', vars), fix: t('Baja la resistencia de la base de {0} hasta que se sature: la corriente de base debe ser al menos la décima parte de la que pide la carga.', vars) }
    : { componentId: e.componentId, why: t('{0} conduce, pero no del todo: entre su drenador y su fuente se quedan {1}, que le faltan a la carga.', vars), fix: t('Sube la tensión de la puerta de {0} bastante por encima de su umbral.', vars) };
}

// ───────────────────────── Ficha de una pieza ─────────────────────────

function pieceFacts(ctx: Ctx, circuit: AnalogCircuit, result: AnalogResult | null, working: ReadonlyMap<string, boolean>): ReadonlyMap<string, PieceFacts> {
  const out = new Map<string, PieceFacts>();
  for (const c of ctx.netlist.components) {
    const def = ctx.input.resolve(c.typeId);
    if (!def) continue;
    const pins = def.pins.map((p) => {
      const net = ctx.net(c.id, p.id) ?? null;
      const known = net === GROUND || (net !== null && result?.voltages[net] !== undefined);
      return { pin: p.label, net, volts: result && net !== null && known ? at(result, net) : null };
    });
    const [a, b] = pins;
    const voltage = pins.length === 2 && a?.volts != null && b?.volts != null ? a.volts - b.volts : null;
    out.set(c.id, { componentId: c.id, ref: c.ref, name: def.name, pins, voltage, current: result ? pieceCurrent(circuit, result, c.id) : null, working: working.get(c.id) ?? null });
  }
  return out;
}

/** Corriente por una pieza de un solo elemento; null si no se puede deducir así. */
function pieceCurrent(circuit: AnalogCircuit, r: AnalogResult, id: string): number | null {
  const own = circuit.elements.filter((e) => e.componentId === id);
  const [e] = own;
  if (!e || own.length !== 1) return null;
  if (e.kind === 'R') return e.value <= R_CLOSED ? null : (at(r, e.a) - at(r, e.b)) / e.value;
  if (e.kind === 'D') return diodeCurrent(e.model, at(r, e.a) - at(r, e.k));
  if (e.kind === 'V') return r.currents[e.name]?.[0] ?? null;
  return null;
}

/** Hallazgos que afectan a una pieza, para responder «¿qué le pasa a D1?». */
export const findingsFor = (report: TutorReport, componentId: string): Finding[] => report.findings.filter((f) => f.components.includes(componentId));
