import {
  MnaError,
  diodeCurrent,
  indicatorValue,
  lowerToAnalog,
  mnaOperatingPoint,
  mnaTransient,
  probeValues,
  sampleAt,
  type AnalogCircuit,
  type AnalogResult,
  type Indicator,
} from '@elab/analog';
import { ArduinoSimulation, BOARDS, CosimError, HEX_FILE, HexError, parseIntelHex } from '@elab/arduino';
import { formatEngineering } from '@elab/component-sdk';
import { DigitalError, DigitalSimulator, LOGIC_TEXT, LZ, busValue, lowerToDigital, truthTable, valueAt, type DigitalCircuit, type DigitalResult, type Logic } from '@elab/digital';
import { buildNetlist, type Diagnostic } from '@elab/netlist';
import { PROCESSES, PlcCompileError, PlcRuntimeError, PlcRuntime, compilePlc } from '@elab/plc';
import type { Project } from '@elab/schema';
import { resolveType } from './builder.js';
import type { ArduinoStep, Check, CheckResult, PlcStep, Range } from './model.js';
import { number, say, useVerifyLanguage, type VerifyLang } from './messages.js';

/** Corriente a partir de la cual un LED se considera encendido. */
export const LED_ON_AMPS = 1e-3;
/** Duración máxima de un guion de Arduino (s): acota el tiempo de corrección en el navegador. */
const MAX_SCRIPT_SECONDS = 30;
/** Duración máxima de un guion de PLC (ms): un ciclo de escaneo cuesta mucho menos que la co-simulación. */
const MAX_PLC_MS = 180_000;

const inRange = (v: number, r: Range): boolean => v >= r.min && v <= r.max;

function rangeText(r: Range, unit: string): string {
  return say('entre {0} y {1}', formatEngineering(r.min, unit, 3), formatEngineering(r.max, unit, 3));
}

const failAll = (checks: readonly Check[], detail: string): CheckResult[] => checks.map((c) => ({ label: c.label, ok: false, detail }));

function diagnosticsText(diagnostics: readonly Diagnostic[]): string {
  const errors = diagnostics.filter((d) => d.severity === 'error');
  const [first] = errors;
  if (!first) return '';
  return errors.length === 1 ? say('El circuito tiene un error: {0}', first.message) : say('El circuito tiene {0} errores; el primero: {1}', errors.length, first.message);
}

/**
 * Las comprobaciones nombran componentes por identificador o por referencia visible (R1,
 * VM2…): así un ejercicio puede pedir un instrumento que el alumno añade en el editor.
 */
function normalize(project: Project, checks: readonly Check[]): Check[] {
  const ids = new Set(project.circuit.components.map((c) => c.id));
  const byRef = new Map(project.circuit.components.map((c) => [c.ref, c.id]));
  const id = (name: string): string => (ids.has(name) ? name : (byRef.get(name) ?? name));
  const step = (st: ArduinoStep): ArduinoStep => {
    if ('press' in st) return { ...st, press: id(st.press) };
    if ('pot' in st) return { ...st, pot: id(st.pot) };
    if ('sensor' in st) return { ...st, sensor: id(st.sensor) };
    if ('expectActuator' in st) return { ...st, expectActuator: id(st.expectActuator) };
    if ('expectLed' in st) return { ...st, expectLed: id(st.expectLed) };
    if ('expectReading' in st) return { ...st, expectReading: id(st.expectReading) };
    return st;
  };
  return checks.map((c) => {
    if (c.kind === 'arduino') return { ...c, steps: c.steps.map(step) };
    if (c.kind === 'plc') return c;
    return { ...c, component: id(c.component) };
  });
}

/**
 * Comprueba los resultados de un proyecto con los motores de simulación. Nunca lanza. `lang`
 * es el idioma de los detalles; las etiquetas de las comprobaciones se devuelven tal cual.
 */
export function verifyProject(project: Project, requested: readonly Check[], lang: VerifyLang = 'es'): CheckResult[] {
  useVerifyLanguage(lang);
  const checks = normalize(project, requested);
  const results = new Map<Check, CheckResult>();
  const analog = checks.filter((c) => c.kind === 'reading' || c.kind === 'led' || c.kind === 'actuator');
  const digital = checks.filter((c) => c.kind === 'logic' || c.kind === 'hex' || c.kind === 'truth-table');
  const add = (list: readonly Check[], out: readonly CheckResult[]): void => list.forEach((c, i) => results.set(c, out[i] ?? { label: c.label, ok: false, detail: say('Sin resultado.') }));
  if (analog.length > 0) add(analog, verifyAnalog(project, analog));
  if (digital.length > 0) add(digital, verifyDigital(project, digital));
  for (const c of checks) {
    if (c.kind === 'arduino') results.set(c, verifyArduino(project, c.label, c.steps));
    else if (c.kind === 'plc') results.set(c, verifyPlc(project, c.label, c.steps));
  }
  return checks.map((c) => results.get(c) ?? { label: c.label, ok: false, detail: say('Sin resultado.') });
}

// ---------------------------------------------------------------- analógico

function lowerAnalog(project: Project): AnalogCircuit | string {
  const { circuit, diagnostics } = lowerToAnalog(buildNetlist(project.circuit, { resolve: resolveType }), resolveType);
  return diagnosticsText(diagnostics) || circuit;
}

function verifyAnalog(project: Project, checks: readonly Check[]): CheckResult[] {
  const circuit = lowerAnalog(project);
  if (typeof circuit === 'string') return failAll(checks, circuit);
  let op: AnalogResult | null = null;
  let tran: AnalogResult | null = null;
  try {
    if (checks.some((c) => c.kind === 'led' || c.kind === 'actuator' || (c.kind === 'reading' && c.at === undefined))) op = mnaOperatingPoint(circuit);
    if (checks.some((c) => c.kind === 'reading' && c.at !== undefined)) {
      const t = project.simulation.tran;
      if (!t) return failAll(checks, say('El proyecto no tiene configurado el análisis transitorio.'));
      tran = mnaTransient(circuit, t.step, t.stop, { maxPoints: 200_000 });
    }
  } catch (e) {
    if (e instanceof MnaError) return failAll(checks, say('El simulador no pudo resolver el circuito: {0}', e.message));
    throw e;
  }
  return analogResults(circuit, { op, tran }, checks);
}

/** Punto de operación y transitorio de un circuito; null si no se calculó. */
interface AnalogResults {
  readonly op: AnalogResult | null;
  readonly tran: AnalogResult | null;
}

/** Comprueba lecturas, LED y actuadores sobre resultados ya calculados, con el motor que sea. */
export function checkAnalogResults(project: Project, circuit: AnalogCircuit, results: AnalogResults, checks: readonly Check[]): CheckResult[] {
  return analogResults(circuit, results, normalize(project, checks));
}

function analogResults(circuit: AnalogCircuit, results: AnalogResults, checks: readonly Check[]): CheckResult[] {
  return checks.map((c) => {
    if (c.kind === 'led') return ledCheck(circuit, results.op, c);
    if (c.kind === 'actuator') return actuatorCheck(circuit, results.op, c);
    if (c.kind === 'reading') return readingCheck(circuit, c.at === undefined ? results.op : results.tran, c);
    return { label: c.label, ok: false, detail: say('Comprobación no analógica.') };
  });
}

function readingCheck(circuit: AnalogCircuit, result: AnalogResult | null, c: Extract<Check, { kind: 'reading' }>): CheckResult {
  const probe = circuit.probes.find((p) => p.componentId === c.component);
  if (!probe || !result) return { label: c.label, ok: false, detail: say('Falta el instrumento {0} o no está conectado.', c.component) };
  const values = probeValues(result, probe);
  if (!values) return { label: c.label, ok: false, detail: say('No hay lectura de {0}.', probe.label) };
  const v = c.at !== undefined && result.axis ? sampleAt(result.axis, values, c.at) : (values[0] ?? Number.NaN);
  const unit = probe.kind === 'current' ? 'A' : 'V';
  const when = c.at === undefined ? '' : say(' a los {0}', formatEngineering(c.at, 's', 3));
  const ok = inRange(v, c.range);
  return { label: c.label, ok, detail: say('{0} marca {1}{2}; se espera {3}.', probe.label, formatEngineering(v, unit, 3), when, rangeText(c.range, unit)) };
}

/** Texto de la medida de un actuador: rpm de un motor o voltios de un zumbador. */
type ActuatorKind = Indicator['kind'];

const TURNS: ReadonlySet<ActuatorKind> = new Set(['motor', 'motor3']);
const percent = (v: number): string => `${number(v * 100, 0)} %`;

function actuatorText(kind: ActuatorKind, v: number): string {
  if (TURNS.has(kind)) return `${number(Math.round(v))} rpm`;
  if (kind === 'load') return say('{0} de su potencia', percent(v));
  if (kind === 'contactor') return say(v > 0.5 ? 'cerrado' : 'abierto');
  return formatEngineering(v, kind === 'relay' ? 'A' : 'V', 3);
}

function actuatorRange(kind: ActuatorKind, r: Range): string {
  if (kind === 'load') return say('entre {0} y {1}', percent(r.min), percent(r.max));
  if (kind === 'contactor') return say(r.min >= 0.5 ? 'cerrado' : 'abierto');
  return TURNS.has(kind) ? say('entre {0} y {1} rpm', number(r.min), number(r.max)) : rangeText(r, kind === 'relay' ? 'A' : 'V');
}

const ACTUATOR_VERB: Readonly<Record<ActuatorKind, string>> = { motor: 'el motor gira a', buzzer: 'el zumbador recibe', relay: 'la bobina del relé conduce', load: 'el aparato recibe', motor3: 'el motor gira a', contactor: 'el contactor está' };

function actuatorCheck(circuit: AnalogCircuit, result: AnalogResult | null, c: Extract<Check, { kind: 'actuator' }>): CheckResult {
  const ind = circuit.indicators?.find((i) => i.componentId === c.component);
  if (!ind || !result) return { label: c.label, ok: false, detail: say('No se encuentra el actuador {0}.', c.component) };
  const v = indicatorValue(ind, (result.voltages[ind.plus]?.[0] ?? 0) - (result.voltages[ind.minus]?.[0] ?? 0));
  const verb = say(ACTUATOR_VERB[ind.kind]);
  const what = verb.charAt(0).toUpperCase() + verb.slice(1);
  return { label: c.label, ok: inRange(v, c.range), detail: say('{0} {1}; se espera {2}.', what, actuatorText(ind.kind, v), actuatorRange(ind.kind, c.range)) };
}

function ledCheck(circuit: AnalogCircuit, result: AnalogResult | null, c: Extract<Check, { kind: 'led' }>): CheckResult {
  const el = circuit.elements.find((e) => e.kind === 'D' && e.componentId === c.component);
  if (!el || el.kind !== 'D' || !result) return { label: c.label, ok: false, detail: say('No se encuentra el LED {0}.', c.component) };
  const va = result.voltages[el.a]?.[0] ?? 0;
  const vk = result.voltages[el.k]?.[0] ?? 0;
  const i = diodeCurrent(el.model, va - vk);
  const lit = i > LED_ON_AMPS;
  return { label: c.label, ok: lit === c.lit, detail: say(lit ? 'El LED conduce {0}: está encendido.' : 'El LED conduce {0}: está apagado.', formatEngineering(i, 'A', 3)) };
}

// ---------------------------------------------------------------- digital

function verifyDigital(project: Project, checks: readonly Check[]): CheckResult[] {
  const { circuit, diagnostics } = lowerToDigital(buildNetlist(project.circuit, { resolve: resolveType }), resolveType);
  const problem = diagnosticsText(diagnostics);
  if (problem) return failAll(checks, problem);
  const timed = checks.filter((c) => c.kind === 'logic' || c.kind === 'hex');
  let run: DigitalResult | null = null;
  try {
    if (timed.length > 0) {
      const stopNs = Math.round(Math.max(...timed.map((c) => (c.kind === 'logic' || c.kind === 'hex' ? c.at : 0))) * 1e9) + 1;
      run = new DigitalSimulator(circuit).run({ stop: stopNs, record: true });
    }
    return checks.map((c) => digitalCheck(circuit, run, c));
  } catch (e) {
    if (e instanceof DigitalError) return failAll(checks, say('El simulador digital se detuvo: {0}', e.message));
    throw e;
  }
}

function digitalCheck(circuit: DigitalCircuit, run: DigitalResult | null, c: Check): CheckResult {
  const device = circuit.devices.find((d) => 'component' in c && d.componentId === c.component);
  if (!device) return { label: c.label, ok: false, detail: say('Falta el componente que se comprueba.') };
  if (c.kind === 'truth-table') {
    const table = truthTable(circuit);
    const col = table.outputs.indexOf(device.ref);
    const got = col < 0 ? '' : table.rows.map((r) => LOGIC_TEXT[r.out[col] ?? LZ]).join('');
    return { label: c.label, ok: got === c.column, detail: say('Columna de {0} en la tabla de verdad: {1}; se espera {2}.', device.ref, got || say('(sin datos)'), c.column) };
  }
  if (!run || (c.kind !== 'logic' && c.kind !== 'hex')) return { label: c.label, ok: false, detail: say('Sin simulación.') };
  const t = Math.round(c.at * 1e9);
  const when = formatEngineering(c.at, 's', 3);
  const bits: Logic[] = device.inputs.map((net) => (net ? valueAt(run.waves[net], t) : LZ));
  if (c.kind === 'logic') {
    const v = bits[0] ?? LZ;
    return { label: c.label, ok: v === c.value, detail: say('{0} vale {1} a los {2}; se espera {3}.', device.ref, LOGIC_TEXT[v], when, c.value) };
  }
  const value = busValue(bits);
  const shown = value === null ? say('un valor indeterminado') : value.toString(16).toUpperCase();
  return { label: c.label, ok: value === c.value, detail: say('{0} muestra {1} a los {2}; se espera {3}.', device.ref, shown, when, c.value.toString(16).toUpperCase()) };
}

// ---------------------------------------------------------------- Arduino

function startArduino(project: Project): { sim: ArduinoSimulation; circuit: AnalogCircuit } | string {
  const { circuit, diagnostics } = lowerToAnalog(buildNetlist(project.circuit, { resolve: resolveType }), resolveType, { realtime: true });
  const problem = diagnosticsText(diagnostics);
  if (problem) return problem;
  const programs = new Map<string, Uint8Array>();
  for (const mcu of circuit.mcus ?? []) {
    const hex = project.code?.find((u) => u.boardComponentId === mcu.componentId)?.files[HEX_FILE];
    const board = BOARDS[mcu.board];
    if (board?.language === 'micropython') return say('La comprobación automática no ejecuta programas de MicroPython ({0}).', mcu.ref);
    if (!hex || !board) return say('La placa {0} no tiene un programa cargado.', mcu.ref);
    try {
      programs.set(mcu.componentId, parseIntelHex(hex, board.flashBytes));
    } catch (e) {
      if (e instanceof HexError) return say('El programa de {0} no es válido: {1}', mcu.ref, e.message);
      throw e;
    }
  }
  try {
    return { sim: new ArduinoSimulation(circuit, programs), circuit };
  } catch (e) {
    if (e instanceof CosimError) return e.message;
    throw e;
  }
}

interface ArduinoRun {
  readonly sim: ArduinoSimulation;
  readonly circuit: AnalogCircuit;
  serial: string;
}

function verifyArduino(project: Project, label: string, steps: readonly ArduinoStep[]): CheckResult {
  const started = startArduino(project);
  if (typeof started === 'string') return { label, ok: false, detail: started };
  const { sim } = started;
  const state: ArduinoRun = { sim, circuit: started.circuit, serial: '' };
  let elapsed = 0;
  try {
    for (const step of steps) {
      if ('run' in step) {
        elapsed += step.run;
        if (elapsed > MAX_SCRIPT_SECONDS) return { label, ok: false, detail: say('El guion supera el tiempo máximo de simulación.') };
        // Las lecturas son medias desde la instantánea anterior: cada tramo se mide aparte.
        sim.snapshot();
        sim.run(step.run);
        continue;
      }
      if ('expectBlink' in step) {
        elapsed += step.window;
        if (elapsed > MAX_SCRIPT_SECONDS) return { label, ok: false, detail: say('El guion supera el tiempo máximo de simulación.') };
        const failure = blinkStep(sim, step);
        if (failure) return { label, ok: false, detail: failure };
        continue;
      }
      const failure = arduinoStep(state, step);
      if (failure) return { label, ok: false, detail: failure };
    }
  } catch (e) {
    if (e instanceof CosimError) return { label, ok: false, detail: e.message };
    throw e;
  }
  return { label, ok: true, detail: say('El programa y el circuito se comportan como se espera.') };
}

/** Intervalo de muestreo al medir un parpadeo: 1 ms basta hasta unos 100 Hz. */
const BLINK_SAMPLE_S = 1e-3;

/** Mide la frecuencia del LED por sus encendidos (flancos de apagado a encendido). */
function blinkStep(sim: ArduinoSimulation, step: Extract<ArduinoStep, { expectBlink: string }>): string | null {
  sim.snapshot();
  const rises: number[] = [];
  let lit: boolean | null = null;
  const samples = Math.round(step.window / BLINK_SAMPLE_S);
  for (let i = 0; i < samples; i++) {
    sim.run(BLINK_SAMPLE_S);
    const now = (sim.snapshot().diodeCurrents[step.expectBlink] ?? 0) > LED_ON_AMPS;
    if (lit === false && now) rises.push(sim.time);
    lit = now;
  }
  const hz = (v: number): string => `${number(v, 2)} Hz`;
  const wanted = say('se esperaba entre {0} y {1}', hz(step.range.min), hz(step.range.max));
  const first = rises[0];
  const last = rises.at(-1);
  if (rises.length < 2 || first === undefined || last === undefined) {
    return say('En {0} el LED no llega a parpadear dos veces ({1}); {2}.', formatEngineering(step.window, 's', 3), say(lit ? 'se queda encendido' : 'se queda apagado o casi'), wanted);
  }
  const f = (rises.length - 1) / (last - first);
  return inRange(f, step.range) ? null : say('El LED parpadea a {0}; {1}.', hz(f), wanted);
}

/** Aplica un paso que no es de tiempo; devuelve el motivo del fallo de una expectativa. */
function arduinoStep(s: ArduinoRun, step: Exclude<ArduinoStep, { run: number } | { expectBlink: string }>): string | null {
  if ('press' in step) s.sim.setClosed(step.press, step.closed);
  else if ('pot' in step) s.sim.setPosition(step.pot, step.position);
  else if ('sensor' in step) s.sim.setSensor(step.sensor, step.value);
  else if ('serialIn' in step) s.sim.serialWrite(firstBoard(s.sim), new TextEncoder().encode(step.serialIn));
  else if ('expectPin' in step) {
    const [board] = Object.keys(s.sim.snapshot().pins).map((k) => k.split(':')[0]);
    const mode = s.sim.snapshot().pins[`${board ?? ''}:${step.expectPin}`];
    const level = mode === 'high' ? 'high' : 'low';
    if (level !== step.level) return say('A los {0}, {1} está en {2}; se esperaba {3}.', formatEngineering(s.sim.time, 's', 3), step.expectPin, levelText(level), levelText(step.level));
  } else if ('expectLed' in step) {
    const i = s.sim.snapshot().diodeCurrents[step.expectLed] ?? 0;
    if (i > LED_ON_AMPS !== step.lit) return say(step.lit ? 'A los {0}, el LED conduce {1}: se esperaba encendido.' : 'A los {0}, el LED conduce {1}: se esperaba apagado.', formatEngineering(s.sim.time, 's', 3), formatEngineering(i, 'A', 3));
  } else if ('expectActuator' in step) {
    const ind = s.circuit.indicators?.find((i) => i.componentId === step.expectActuator);
    if (!ind) return say('No se encuentra el actuador {0}.', step.expectActuator);
    const v = s.sim.snapshot().indicators[step.expectActuator] ?? Number.NaN;
    if (!inRange(v, step.range)) return say('A los {0}, {1} {2}; se esperaba {3}.', formatEngineering(s.sim.time, 's', 3), say(ACTUATOR_VERB[ind.kind]), actuatorText(ind.kind, v), actuatorRange(ind.kind, step.range));
  } else if ('expectReading' in step) {
    const index = s.circuit.probes.findIndex((p) => p.componentId === step.expectReading);
    if (index < 0) return say('Falta el instrumento {0} o no está conectado.', step.expectReading);
    const v = s.sim.snapshot().probes[index] ?? Number.NaN;
    const unit = s.circuit.probes[index]?.kind === 'current' ? 'A' : 'V';
    if (!inRange(v, step.range)) return say('El instrumento marca {0}; se esperaba {1}.', formatEngineering(v, unit, 3), rangeText(step.range, unit));
  } else {
    for (const bytes of s.sim.takeSerial().values()) s.serial += new TextDecoder().decode(bytes);
    if ('expectSerialValue' in step) return serialValue(s.serial, step.expectSerialValue);
    if (!s.serial.includes(step.expectSerial)) return say('El monitor serie no muestra «{0}». Recibido: «{1}».', step.expectSerial.trim(), s.serial.trim().slice(-120));
  }
  return null;
}

/**
 * Número con que termina una línea («Temp: -12.5 » → −12,5), o null. Se recorre desde el final
 * en lugar de usar una expresión regular anclada en `$`, que es cuadrática con líneas largas.
 */
export function trailingNumber(line: string): number | null {
  const text = line.trimEnd();
  const digit = (i: number): boolean => (text[i] ?? '') >= '0' && (text[i] ?? '') <= '9';
  let i = text.length;
  while (i > 0 && digit(i - 1)) i--;
  if (i === text.length) return null;
  // Parte decimal: «12.5» → retrocede hasta el punto y los dígitos de antes.
  if (i > 1 && text[i - 1] === '.' && digit(i - 2)) {
    i--;
    while (i > 0 && digit(i - 1)) i--;
  }
  if (i > 0 && text[i - 1] === '-') i--;
  return Number(text.slice(i));
}

/** Comprueba el último número que llegó en una línea completa del monitor serie. */
function serialValue(serial: string, range: Range): string | null {
  const lines = serial.split('\r\n').slice(0, -1);
  const numbers = lines.map(trailingNumber);
  const value = numbers.findLast((n) => n !== null) ?? Number.NaN;
  if (Number.isNaN(value)) return say('El monitor serie no ha recibido ningún número.');
  return inRange(value, range) ? null : say('El monitor serie muestra {0}; se esperaba entre {1} y {2}.', value, range.min, range.max);
}

const levelText = (l: 'high' | 'low'): string => say(l === 'high' ? 'alto (HIGH)' : 'bajo (LOW)');

function firstBoard(sim: ArduinoSimulation): string {
  const [key] = Object.keys(sim.snapshot().pins);
  return key?.split(':')[0] ?? '';
}

// ---------------------------------------------------------------- PLC

/** Magnitudes de los procesos con su nombre y su unidad para el alumno. */
const STATE_TEXT: Readonly<Record<string, { readonly name: string; readonly format: (v: number) => string }>> = {
  level: { name: 'el nivel', format: (v) => `${number(v * 100, 1)} %` },
  speed: { name: 'la velocidad', format: (v) => say('{0} % de la nominal', number(v * 100, 0)) },
  overflow: { name: 'el agua rebosada', format: (v) => `${number(v, 1)} l` },
  conflicts: { name: 'los conflictos de verdes', format: (v) => number(v) },
  delivered: { name: 'las cajas recogidas', format: (v) => number(v) },
  fallen: { name: 'las cajas caídas', format: (v) => number(v) },
  position: { name: 'la posición de la cabina', format: (v) => say('piso {0}', number(v, 2)) },
  faults: { name: 'las maniobras peligrosas', format: (v) => number(v) },
};

function stateText(key: string, v: number, named = true): string {
  const t = STATE_TEXT[key] ?? { name: key, format: (x: number) => number(x) };
  return named ? say('{0} vale {1}', say(t.name), t.format(v)) : t.format(v);
}

function verifyPlc(project: Project, label: string, steps: readonly PlcStep[]): CheckResult {
  const plc = project.plc;
  if (!plc) return { label, ok: false, detail: say('El proyecto no tiene programa de PLC.') };
  let rt: PlcRuntime;
  try {
    rt = new PlcRuntime(compilePlc(plc).program, { cycleMs: plc.cycleMs });
  } catch (e) {
    if (e instanceof PlcCompileError) return { label, ok: false, detail: say('El programa no compila: {0}', e.message) };
    throw e;
  }
  const def = plc.process === 'none' ? undefined : PROCESSES.get(plc.process);
  const proc = def?.create();
  const operator = new Map<number, boolean>();
  try {
    for (const step of steps) {
      if ('run' in step) {
        if (rt.time + step.run > MAX_PLC_MS) return { label, ok: false, detail: say('El guion supera el tiempo máximo de simulación.') };
        const end = rt.time + step.run;
        while (rt.time < end) {
          if (proc) {
            const io = proc.inputs(operator);
            io.bits.forEach((b, i) => rt.setInput(i, b));
            io.words.forEach((w, i) => rt.setInputWord(i, w));
          } else operator.forEach((on, i) => rt.setInput(i, on));
          rt.scan();
          proc?.step(plc.cycleMs, (i) => rt.output(i));
        }
      } else if ('operate' in step) operator.set(step.operate, step.on);
      else if ('expectOutput' in step) {
        const on = rt.output(step.expectOutput);
        if (on !== step.on) return { label, ok: false, detail: say(on ? 'A los {0} ms, %QX0.{1} está activada; se esperaba desactivada.' : 'A los {0} ms, %QX0.{1} está desactivada; se esperaba activada.', rt.time, step.expectOutput) };
      } else {
        const v = proc?.state[step.expectState] ?? Number.NaN;
        if (!inRange(v, step.range)) return { label, ok: false, detail: say('A los {0} s, {1}; se esperaba entre {2} y {3}.', number(rt.time / 1000), stateText(step.expectState, v), stateText(step.expectState, step.range.min, false), stateText(step.expectState, step.range.max, false)) };
      }
    }
  } catch (e) {
    if (e instanceof PlcRuntimeError) return { label, ok: false, detail: say('Error de ejecución: {0}', e.message) };
    throw e;
  }
  return { label, ok: true, detail: say('El PLC y el proceso se comportan como se espera.') };
}
