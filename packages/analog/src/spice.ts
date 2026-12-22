import { GROUND, noiseTones, wavePulse, type AnalogCircuit, type AnalogResult, type Analysis, type BjtModel, type DiodeModel, type Element, type MosModel } from './ir.js';
import { OPAMP_MIN_HALF, SWITCH_ARG_LIMIT } from './mna/devices.js';

/**
 * Generación de la netlist SPICE para ngspice y lectura de sus resultados.
 *
 * - Los nombres de nodo se pasan a minúsculas (SPICE no distingue mayúsculas) y se
 *   desambiguan si dos redes coinciden.
 * - Cada nodo lleva una resistencia de 1 TΩ a tierra, la misma conductancia mínima
 *   (GMIN) que usa el solver MNA, para que un nodo flotante no deje la matriz singular
 *   y ambos motores resuelvan exactamente el mismo circuito.
 * - Transistores: BJT de Gummel-Poon con solo IS, BF y BR, y MOSFET de nivel 1 con
 *   W = L = 100 µm y el sustrato en la fuente, las mismas ecuaciones que el solver MNA.
 * - El operacional es una fuente B con la misma expresión que usa el solver MNA.
 * - El transitorio usa `uic`: las fuentes se conectan en t = 0 y condensadores y
 *   bobinas parten de sus valores iniciales.
 */

export const GMIN_RESISTANCE = 1e12;

export interface SpiceDeck {
  readonly text: string;
  /** Nombre de nodo SPICE (minúsculas) → id de red. */
  readonly nodeOf: ReadonlyMap<string, string>;
  /** Nombre de vector de corriente de rama (`v_v1#branch`) → nombre del elemento. */
  readonly branchOf: ReadonlyMap<string, string>;
}

const num = (v: number): string => {
  if (!Number.isFinite(v)) throw new RangeError(`Valor no finito en la netlist: ${v}`);
  return String(v);
};

/**
 * Netlist completa del circuito. Con `saveOnly`, ngspice guarda solo lo que lee
 * {@link fromSpice}: importa en los transitorios de millones de puntos.
 */
export function toSpice(circuit: AnalogCircuit, analysis: Analysis, title = 'Electronics Lab', saveOnly = false): SpiceDeck {
  const spiceName = new Map<string, string>([[GROUND, '0']]);
  const nodeOf = new Map<string, string>([['0', GROUND]]);
  for (const id of circuit.nodes) {
    const base = `n_${id.toLowerCase().replace(/[^a-z0-9_]/g, '_')}`;
    let name = base;
    for (let i = 2; nodeOf.has(name); i++) name = `${base}_${i}`;
    spiceName.set(id, name);
    nodeOf.set(name, id);
  }
  const node = (id: string): string => spiceName.get(id) ?? '0';

  const lines = [`* ${title.replace(/[\r\n]/g, ' ')}`];
  const models = new Map<string, string>();
  const branchOf = new Map<string, string>();
  for (const e of circuit.elements) {
    lines.push(elementLine(e, node));
    const model = modelLine(e);
    if (model) models.set(model[0], model[1]);
    if (e.kind === 'X') models.set(`x:${e.subckt}`, e.definition);
    if (e.kind === 'V' || e.kind === 'L' || e.kind === 'OA') branchOf.set(`${e.name.toLowerCase()}#branch`, e.name);
    if (e.kind === 'XF') branchOf.set(`v${e.name.toLowerCase()}_s#branch`, e.name);
  }
  lines.push(...models.values());
  circuit.nodes.forEach((id, i) => lines.push(`R__gmin${i + 1} ${node(id)} 0 ${num(GMIN_RESISTANCE)}`));
  if (saveOnly) {
    for (const name of nodeOf.keys()) if (name !== '0') lines.push(`.save v(${name})`);
    for (const branch of branchOf.keys()) lines.push(`.save i(${branch.replace('#branch', '')})`);
  }
  lines.push(analysisLine(analysis), '.end');
  return { text: lines.join('\n'), nodeOf, branchOf };
}

const diodeModel = (m: DiodeModel): string => `.model ${m.name} D(IS=${num(m.is)} N=${num(m.n)} RS=${num(m.rs)})`;
const bjtModel = (m: BjtModel): string => {
  const emission = m.nf === undefined ? '' : ` NF=${num(m.nf)} NR=${num(m.nf)}`;
  return `.model ${m.name} ${m.polarity.toUpperCase()}(IS=${num(m.is)} BF=${num(m.bf)} BR=${num(m.br)}${emission})`;
};
const mosModel = (m: MosModel): string =>
  `.model ${m.name} ${m.polarity.toUpperCase()}(LEVEL=1 VTO=${num(m.vto)} KP=${num(m.kp)} LAMBDA=${num(m.lambda)} IS=${num(m.is)})`;

/** Línea `.model` que necesita el elemento, con su nombre. */
function modelLine(e: Element): readonly [string, string] | undefined {
  if (e.kind === 'D') return [e.model.name, diodeModel(e.model)];
  if (e.kind === 'Q') return [e.model.name, bjtModel(e.model)];
  if (e.kind === 'M') return [e.model.name, mosModel(e.model)];
  return undefined;
}

/** Salida del operacional: m + h·tanh(A·(v+ − v−)/h), igual que opampEval. */
function opampExpression(e: Extract<Element, { kind: 'OA' }>, node: (id: string) => string): string {
  const v = (id: string): string => (node(id) === '0' ? '0' : `v(${node(id)})`);
  const half = `max((${v(e.vcc)}-${v(e.vee)})/2,${num(OPAMP_MIN_HALF)})`;
  return `(${v(e.vcc)}+${v(e.vee)})/2+${half}*tanh(${num(e.gain)}*(${v(e.p)}-${v(e.n)})/${half})`;
}

/** Contacto controlado: corriente (v(a) − v(b))·g(v(cp) − v(cn)), igual que switchEval. */
function switchExpression(e: Extract<Element, { kind: 'G' }>, node: (id: string) => string): string {
  const v = (id: string): string => (node(id) === '0' ? '0' : `v(${node(id)})`);
  const lim = num(SWITCH_ARG_LIMIT);
  const u = `min(max((${v(e.cp)}-${v(e.cn)}-${num(e.vth)})/${num(e.width)},-${lim}),${lim})`;
  return `(${v(e.a)}-${v(e.b)})*(${num(e.gOff)}+${num(e.gOn - e.gOff)}/(1+exp(-${u})))`;
}

/** Transformador ideal: fuente E en el secundario, sensor de corriente y fuente F en el primario. */
function transformerLines(e: Extract<Element, { kind: 'XF' }>, node: (id: string) => string): string {
  const mid = `${e.name.toLowerCase()}_m`;
  return [
    `E${e.name} ${node(e.p2)} ${mid} ${node(e.p1)} ${node(e.n1)} ${num(1 / e.ratio)}`,
    `V${e.name}_s ${mid} ${node(e.n2)} DC 0`,
    `F${e.name} ${node(e.p1)} ${node(e.n1)} V${e.name}_s ${num(-1 / e.ratio)}`,
  ].join('\n');
}

/**
 * Fuente con emisoras de AM y FM y ruido: una fuente B con la suma de las señales (la misma
 * expresión que amValue, fmValue y noiseValue del solver MNA) en serie con la fuente V de 0 V que mide
 * la corriente de rama. Las funciones AM() y SFFM() de ngspice no se usan porque la
 * versión WASM ignora AM().
 */
function modulatedSourceLines(e: Extract<Element, { kind: 'V' }>, node: (id: string) => string): string {
  const mid = `${e.name.toLowerCase()}_am`;
  const twoPi = num(2 * Math.PI);
  const terms = [
    ...(e.am ?? []).map((s) => `${num(s.amplitude)}*(1+${num(s.depth)}*sin(${twoPi}*${num(s.audio)}*time))*sin(${twoPi}*${num(s.carrier)}*time)`),
    ...(e.fm ?? []).map((s) => `${num(s.amplitude)}*sin(${twoPi}*${num(s.carrier)}*time+${num(s.deviation / s.audio)}*sin(${twoPi}*${num(s.audio)}*time))`),
    ...(e.noise ? noiseTones(e.noise) : []).map((s) => {
      const wander = s.wander.map((w) => `+${num(w.index)}*sin(${twoPi}*${num(w.rate)}*time+${num(w.shift)})`).join('');
      return `${num(s.amplitude)}*sin(${twoPi}*${num(s.frequency)}*time+${num(s.phase)}${wander})`;
    }),
  ];
  return [`${e.name} ${node(e.p)} ${mid} DC 0`, `B${e.name}_am ${mid} ${node(e.n)} V=${num(e.dc)}+${terms.join('+') || '0'}`].join('\n');
}

/**
 * Generador de funciones: PULSE para cuadrada, triangular y sierra (los mismos tiempos que
 * pulseValue del solver MNA) y una fuente B con la fase de sweepPhase para el barrido.
 */
function waveSourceLines(e: Extract<Element, { kind: 'V' }>, w: NonNullable<Extract<Element, { kind: 'V' }>['wave']>, node: (id: string) => string): string {
  const ac = e.ac ? ` AC ${num(e.ac.magnitude)} ${num(e.ac.phaseDeg)}` : '';
  const p = wavePulse(w);
  if (p) return `${e.name} ${node(e.p)} ${node(e.n)} DC ${num(p.v1)}${ac} PULSE(${num(p.v1)} ${num(p.v2)} 0 ${num(p.rise)} ${num(p.fall)} ${num(p.width)} ${num(p.period)})`;
  const mid = `${e.name.toLowerCase()}_fg`;
  const twoPi = num(2 * Math.PI);
  const T = num(w.sweepTime);
  const k = num((w.sweepTo - w.frequency) / w.sweepTime);
  const f0 = num(w.frequency);
  const phase = `(time<${T} ? ${twoPi}*(${f0}*time+${k}*time*time/2) : ${twoPi}*(${f0}*${T}+${k}*${T}*${T}/2+${num(w.sweepTo)}*(time-${T})))`;
  return [`${e.name} ${node(e.p)} ${mid} DC 0${ac}`, `B${e.name}_fg ${mid} ${node(e.n)} V=${num(w.offset)}+${num(w.amplitude)}*sin(${phase})`].join('\n');
}

function elementLine(e: Element, node: (id: string) => string): string {
  switch (e.kind) {
    case 'R':
      return `${e.name} ${node(e.a)} ${node(e.b)} ${num(e.value)}`;
    case 'C':
      return `${e.name} ${node(e.a)} ${node(e.b)} ${num(e.value)} IC=${num(e.ic)}`;
    case 'L':
      return `${e.name} ${node(e.a)} ${node(e.b)} ${num(e.value)} IC=${num(e.ic)}`;
    case 'I':
      return `${e.name} ${node(e.p)} ${node(e.n)} DC ${num(e.dc)}`;
    case 'D':
      return `${e.name} ${node(e.a)} ${node(e.k)} ${e.model.name}`;
    case 'Q':
      return `${e.name} ${node(e.c)} ${node(e.b)} ${node(e.e)} ${e.model.name}`;
    case 'M':
      return `${e.name} ${node(e.d)} ${node(e.g)} ${node(e.s)} ${node(e.s)} ${e.model.name} W=100u L=100u`;
    case 'OA':
      return `${e.name} ${node(e.out)} 0 V=${opampExpression(e, node)}`;
    case 'V': {
      if (e.am || e.fm || e.noise) return modulatedSourceLines(e, node);
      if (e.wave) return waveSourceLines(e, e.wave, node);
      const parts = [`${e.name} ${node(e.p)} ${node(e.n)} DC ${num(e.dc)}`];
      if (e.ac) parts.push(`AC ${num(e.ac.magnitude)} ${num(e.ac.phaseDeg)}`);
      if (e.sine) {
        const s = e.sine;
        parts.push(`SIN(${num(s.offset)} ${num(s.amplitude)} ${num(s.frequency)} 0 0 ${num(s.phaseDeg)})`);
      }
      return parts.join(' ');
    }
    case 'G':
      return `${e.name} ${node(e.a)} ${node(e.b)} I=${switchExpression(e, node)}`;
    case 'XF':
      return transformerLines(e, node);
    case 'X': {
      const params = Object.entries(e.params).map(([k, v]) => ` ${k}=${num(v)}`).join('');
      return `${e.name} ${e.nodes.map(node).join(' ')} ${e.subckt}${params}`;
    }
    case 'P':
      throw new RangeError(`${e.name}: los pines de un microcontrolador solo se simulan en tiempo real (solver MNA).`);
  }
}

function analysisLine(a: Analysis): string {
  switch (a.kind) {
    case 'op':
      return '.op';
    case 'tran':
      // TMAX = paso: ngspice no da pasos mayores que el pedido.
      return `.tran ${num(a.step)} ${num(a.stop)} 0 ${num(a.step)} uic`;
    case 'ac':
      return `.ac ${a.sweep} ${a.points} ${num(a.fStart)} ${num(a.fStop)}`;
  }
}

/** Vector de resultado de ngspice (mismo formato que entrega el motor). */
export interface RawVector {
  readonly real: Float64Array;
  readonly imag?: Float64Array;
}

/** Convierte los vectores de ngspice al resultado común, con ids de red y de elemento. */
export function fromSpice(deck: SpiceDeck, analysis: Analysis, vectors: Readonly<Record<string, RawVector>>): AnalogResult {
  const voltages: Record<string, Float64Array> = {};
  const currents: Record<string, Float64Array> = {};
  const iv: Record<string, Float64Array> = {};
  const ic: Record<string, Float64Array> = {};
  let length = 1;
  for (const [key, vec] of Object.entries(vectors)) {
    const nodeId = deck.nodeOf.get(key);
    const element = deck.branchOf.get(key);
    if (nodeId !== undefined && nodeId !== GROUND) {
      voltages[nodeId] = vec.real;
      if (vec.imag) iv[nodeId] = vec.imag;
      length = vec.real.length;
    } else if (element !== undefined) {
      currents[element] = vec.real;
      if (vec.imag) ic[element] = vec.imag;
    }
  }
  const axisVec = analysis.kind === 'tran' ? vectors['time'] : analysis.kind === 'ac' ? vectors['frequency'] : undefined;
  const axis = axisVec ? axisVec.real : null;
  // Tierra siempre vale 0; se incluye para que las sondas no necesiten casos especiales.
  voltages[GROUND] = new Float64Array(axis ? axis.length : length);
  const result: AnalogResult = { analysis: analysis.kind, axis, voltages, currents };
  if (analysis.kind === 'ac') {
    iv[GROUND] = new Float64Array(axis ? axis.length : length);
    return { ...result, imag: { voltages: iv, currents: ic } };
  }
  return result;
}
