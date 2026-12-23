import type { ComponentDefinition } from '@elab/component-sdk';
import { partDefinition } from '@elab/catalog';
import type { Circuit, ComponentInstance, ImportedBoard, LibraryPart } from '@elab/schema';
import { t } from '../../../app/i18n';
import { BuildError, buildCircuit } from '../../../assistant/build';
import { MAX_PARTS, type Recipe, type RecipeNet, type RecipePart } from '../../../assistant/recipe';
import { boundsOf, pinPosition, type Resolver } from '../../../stores/circuit/geometry';
import { genericBox } from './generic';
import { matchPart, type KicadPart, type KicadPin, type PartMatch } from './mapping';
import { TYPE_FIELD, withoutNumber } from './parts';
import { circuitParts, type BoardFile, type BoardPad, type BoardPart } from './pcb-reader';
import { KicadError } from './reader';

/**
 * Circuito de una placa que llega sin su esquema. Las redes salen de los pads y las piezas, de
 * la huella, el valor y la referencia; el dibujo lo hace el mismo trazador que el asistente.
 */

export interface BoardCircuit {
  readonly circuit: Circuit;
  readonly library: readonly LibraryPart[];
  readonly links: ImportedBoard['links'];
  readonly warnings: readonly string[];
}

const GROUND = '0';
/** Nombres de tierra, del más claro al menos. */
const GROUND_NAMES = ['GND', 'GNDREF', 'GNDD', 'GNDA', 'Earth', 'GNDPWR', 'VSS', '0'];

/** Símbolo de las bibliotecas de KiCad que suele llevar cada huella. */
const FOOTPRINTS: readonly (readonly [RegExp, string, string])[] = [
  [/^R_|^Resistors?_/i, 'R', 'Device'],
  [/(^CP_)|Tantalum/i, 'C_Polarized', 'Device'],
  [/^C_|^Capacitors?_/i, 'C', 'Device'],
  [/^L_|^Inductors?_/i, 'L', 'Device'],
  [/^LED_|^LEDs?[:_]/i, 'LED', 'Device'],
  [/^D_|^Diodes?_/i, 'D', 'Device'],
  [/^Potentiometer/i, 'R_Potentiometer', 'Device'],
  [/^Fuse/i, 'Fuse', 'Device'],
  [/^SW_PUSH/i, 'SW_Push', 'Switch'],
  [/^Buzzer/i, 'Buzzer', 'Device'],
];
/** Lo mismo por la letra de la referencia, si la huella no dice nada. */
const PREFIXES: Readonly<Record<string, string>> = { R: 'R', C: 'C', L: 'L', D: 'D', LED: 'LED', RV: 'R_Potentiometer', F: 'Fuse' };
const ZENER = /^(BZ[XVTY]|1N47\d\d|1N52\d\d|MMSZ)/i;
const PNP = /^((2N)?3906|MPSA[5-9][25]|2N2907|2N4403|BC(177|3[02]7|55\d|56[01]|85\d)|BD(13[68]|140)|TIP(32|42|12[567])|S8550|S9012|MMBT3906)/i;
const P_CHANNEL = /^(IRF9|IRF4905|IRF5305|BS250|AO340[17]|IRLML6402|SI2301)/i;

/** Una unidad de un integrado: patillas de sus entradas y de su salida. */
type Unit = readonly [readonly string[], string];
const TWO_INPUTS: readonly Unit[] = [[['1', '2'], '3'], [['4', '5'], '6'], [['9', '10'], '8'], [['12', '13'], '11']];
const NOR_INPUTS: readonly Unit[] = [[['2', '3'], '1'], [['5', '6'], '4'], [['8', '9'], '10'], [['11', '12'], '13']];
const ONE_INPUT: readonly Unit[] = [[['1'], '2'], [['3'], '4'], [['5'], '6'], [['9'], '8'], [['11'], '10'], [['13'], '12']];
const GATES: readonly (readonly [RegExp, readonly Unit[]])[] = [
  [/^(SN|MC|CD|HD|DM)?74[A-Z]*(00|08|32|86)(?!\d)/i, TWO_INPUTS],
  [/^(SN|MC|CD|HD|DM)?74[A-Z]*02(?!\d)/i, NOR_INPUTS],
  [/^(SN|MC|CD|HD|DM)?74[A-Z]*(04|14)(?!\d)/i, ONE_INPUT],
];
/** Operacionales: patillas +, - y salida de cada uno, y la alimentación. */
const OPAMPS: readonly (readonly [RegExp, readonly (readonly [string, string, string])[], string, string])[] = [
  [/^(LM|TL|MC|NE|OP|RC|JRC|NJM|TLC|MCP|LF)?-?(358|2904|072|082|062|1458|4558|5532|272|6002|353|2272)/i, [['3', '2', '1'], ['5', '6', '7']], '8', '4'],
  [/^(LM|TL|MC|TLC|MCP|LF)?-?(324|2902|074|084|064|274|6004|347)/i, [['3', '2', '1'], ['5', '6', '7'], ['10', '9', '8'], ['12', '13', '14']], '4', '11'],
  [/^(LM|UA|µA|TL|OP|CA|LF)?-?(741|071|081|061|07|3140|356|351)(?!\d)/i, [['3', '2', '6']], '7', '4'],
];

const bare = (s: string): string => s.split(':').pop() ?? s;
/** «SN74HC00N» y «74HC00» son el mismo integrado para el simulador. */
const chipName = (value: string): string => value.trim().replace(/^(SN|MC|CD|HD|DM)(?=74)/i, '').toUpperCase();

const pinOf = (p: BoardPad): KicadPin => ({ number: p.number, name: p.name, type: p.type.split('+')[0] ?? '' });

/** Lo que diría su símbolo: uno por unidad en los integrados de varias. */
function symbolsOf(p: BoardPart, pads: readonly BoardPad[]): KicadPart[] {
  const description = p.fields['Description'] || p.description;
  const base = { value: p.value, description, fields: p.fields };
  const pins = pads.map(pinOf);
  if (p.fields[TYPE_FIELD]) return [{ ...base, symbol: '', library: '', pins }];
  const has = (...numbers: readonly string[]): boolean => numbers.every((n) => pads.some((x) => x.number === n));
  const pin = (number: string, name: string, type: string): KicadPin => ({ number, name, type });

  const gate = GATES.find(([re]) => re.test(p.value.trim()));
  if (gate && pads.length >= 14)
    return gate[1].map(([inputs, output]) => ({ ...base, symbol: chipName(p.value).replace(/^(74[A-Z]*\d\d).*$/, '$1'), library: '74xx', pins: [...inputs.map((n) => pin(n, '', 'input')), pin(output, '', 'output')] }));
  const opamp = OPAMPS.find(([re]) => re.test(p.value.trim()));
  if (opamp && has(opamp[2], opamp[3], ...opamp[1].flat()))
    return opamp[1].map(([plus, minus, out]) => ({ ...base, symbol: 'Opamp', library: 'Amplifier_Operational', pins: [pin(plus, '+', 'input'), pin(minus, '-', 'input'), pin(out, '', 'output'), pin(opamp[2], 'V+', 'power_in'), pin(opamp[3], 'V-', 'power_in')] }));

  const names = new Set(pins.map((x) => x.name));
  if (['B', 'C', 'E'].every((n) => names.has(n))) return [{ ...base, symbol: bare(p.value), library: 'Transistor_BJT', description: PNP.test(p.value) || /\bPNP\b/.test(description) ? 'PNP' : 'NPN', pins }];
  if (['G', 'D', 'S'].every((n) => names.has(n))) return [{ ...base, symbol: bare(p.value), library: 'Transistor_FET', description: P_CHANNEL.test(p.value) || /P-Channel/i.test(description) ? 'P-Channel' : 'N-Channel', pins }];

  const [library = '', name = library] = p.footprint.split(':');
  const known = FOOTPRINTS.find(([re]) => re.test(name) || re.test(`${library}_`));
  const byPrefix = pads.length <= 3 ? PREFIXES[withoutNumber(p.ref).toUpperCase()] : undefined;
  // Un condensador montado en una huella de resistencia sigue siendo un condensador: manda la referencia.
  const agrees = known !== undefined && (byPrefix === undefined || kindOf(known[1]) === kindOf(byPrefix));
  const symbol = agrees ? known[1] : byPrefix;
  if (symbol === 'D' && ZENER.test(p.value)) return [{ ...base, symbol: 'D_Zener', library: 'Device', pins }];
  if (symbol !== undefined) return [{ ...base, symbol, library: agrees ? known[2] : 'Device', pins }];
  return [{ ...base, symbol: p.value.trim(), library: '', pins }];
}

/** Familia de un símbolo: «C_Polarized» y «C» son la misma. */
const kindOf = (symbol: string): string => (symbol === 'LED' ? 'D' : (symbol.split('_')[0] ?? symbol));

interface Drawn extends RecipePart {
  /** Patilla de la placa («U1.8») y red de cada pin. */
  readonly pads: ReadonlyMap<string, { readonly pad: string; readonly net: string }>;
}

class Parts {
  readonly drawn: Drawn[] = [];
  readonly library = new Map<string, LibraryPart>();
  readonly unknown: string[] = [];
  readonly notes: string[] = [];
  private readonly refs = new Set<string>();

  constructor(private readonly resolve: Resolver) {}

  add(p: BoardPart): void {
    // Un número repetido (las dos patillas de un pulsador) es la misma patilla.
    const pads = p.pads.filter((x, i, all) => x.number !== '' && x.layers.length > 0 && all.findIndex((y) => y.number === x.number) === i);
    if (pads.length === 0) return;
    const symbols = symbolsOf(p, pads);
    const matches = symbols.map((s) => matchPart(s, this.resolve));
    if (matches.every((m) => m !== null)) {
      matches.forEach((m, i) => this.put(p, matches.length > 1 ? `${p.ref}${String.fromCodePoint(65 + i)}` : p.ref, m, pads));
      return;
    }
    const own = genericBox(bare(p.value) || bare(p.footprint), pads.map(pinOf), p.fields['Description'] || p.description, p.ref);
    this.library.set(own.part.typeId, own.part);
    const inst = this.unique(p.ref);
    this.unknown.push(`${own.part.name} (${inst})`);
    this.drawn.push({ ref: inst, def: partDefinition(own.part), props: {}, pads: new Map(pads.flatMap((x, i) => (own.pinIds[i] === undefined ? [] : [[own.pinIds[i] as string, { pad: `${p.ref}.${x.number}`, net: x.net }] as const]))) });
  }

  private put(p: BoardPart, ref: string, match: PartMatch, pads: readonly BoardPad[]): void {
    const def = this.resolve(match.typeId) as ComponentDefinition;
    const inst = this.unique(ref);
    if (match.note) this.notes.push(`${inst}: ${match.note}`);
    this.drawn.push({ ref: inst, def, props: match.props, pads: new Map(pads.flatMap((x) => (match.pins.has(x.number) ? [[match.pins.get(x.number) as string, { pad: `${p.ref}.${x.number}`, net: x.net }] as const] : []))) });
  }

  private unique(ref: string): string {
    const clean = ref.replace(/[^A-Za-z0-9_]/g, '').slice(0, 28) || 'U';
    let out = clean;
    for (let n = 2; this.refs.has(out); n++) out = `${clean}_${n}`;
    this.refs.add(out);
    return out;
  }
}

/** Nombre de etiqueta de cada red de KiCad: sin la barra de la hoja, sin repetir y con la tierra en su sitio. */
function netNames(nets: readonly string[]): Map<string, string> {
  const ground = GROUND_NAMES.flatMap((g) => nets.filter((n) => n === g || n === `/${g}`))[0];
  const used = new Set([GROUND, 'GND']);
  return new Map(
    nets.map((net) => {
      if (net === ground) return [net, GROUND] as const;
      const clean = net.replace(/^\//, '').slice(-56) || 'N';
      let name = clean;
      for (let n = 2; used.has(name); n++) name = `${clean}_${n}`;
      used.add(name);
      return [net, name] as const;
    }),
  );
}

/** Celdas libres entre dos piezas de la cuadrícula. */
const GAP = 8;
const ROW_WIDTH = 160;

/** Trazar los cables de una placa con más patillas tarda varios segundos. */
const MAX_PINS = 130;

/** Con muchas piezas no se trazan cables: van en filas y cada pin lleva el nombre de su red. */
function rows(parts: readonly RecipePart[], nets: readonly RecipeNet[], newId: () => string): Circuit {
  const labels: Circuit['labels'][number][] = [];
  const netOf = new Map(nets.flatMap((n) => n.pins.map((p) => [`${p.ref}|${p.pinId}`, n.name] as const)));
  let [x, y, tallest] = [0, 0, 0];
  const components = parts.map((p): ComponentInstance => {
    const box = boundsOf([...p.def.pins.map((q) => q.position), { x: 0, y: 0 }]);
    const [width, height] = [Math.max(box.width, p.def.symbol.width), Math.max(box.height, p.def.symbol.height)];
    if (x > 0 && x + width > ROW_WIDTH) [x, y, tallest] = [0, y + tallest + GAP, 0];
    const inst: ComponentInstance = { id: newId(), typeId: p.def.typeId, typeVersion: p.def.version, ref: p.ref, position: { x: Math.round(x - box.x), y: Math.round(y - box.y) }, rotation: 0, flipped: false, props: { ...p.props } };
    x = Math.ceil(x + width + GAP);
    tallest = Math.max(tallest, Math.ceil(height));
    for (const pin of p.def.pins) {
      const name = netOf.get(`${p.ref}|${pin.id}`);
      const at = pinPosition(inst, p.def, pin.id);
      if (name !== undefined && at) labels.push({ id: newId(), name: name === GROUND ? 'GND' : name, attachedTo: { componentId: inst.id, pinId: pin.id }, position: at });
    }
    return inst;
  });
  return { components, wires: [], junctions: [], labels };
}

function draw(parts: readonly Drawn[], nets: readonly RecipeNet[], resolve: Resolver): Circuit {
  let counter = 0;
  const newId = (): string => `k${++counter}`;
  if (parts.length <= MAX_PARTS && nets.reduce((sum, n) => sum + n.pins.length, 0) <= MAX_PINS) {
    const own = new Map(parts.map((p) => [p.def.typeId, p.def]));
    // Los nombres de KiCad («Net-(R1-Pad1)») no valen en una receta: se ponen al final.
    const plain = new Map(nets.map((n, i) => [n.name === GROUND ? GROUND : `N${i}`, n.name]));
    const recipe: Recipe = { title: '', explanation: '', analysis: 'op', parts, nets: [...plain].map(([name], i) => ({ name, pins: nets[i]?.pins ?? [] })), programs: [] };
    try {
      const { circuit } = buildCircuit(recipe, { resolve: (id) => own.get(id) ?? resolve(id), newId });
      return { ...circuit, labels: circuit.labels.map((l) => ({ ...l, name: plain.get(l.name) ?? l.name })) };
    } catch (e) {
      if (!(e instanceof BuildError)) throw e;
    }
  }
  return rows(parts, nets, newId);
}

const short = (list: readonly string[]): string => `${list.slice(0, 8).join('; ')}${list.length > 8 ? '…' : ''}`;

export function boardCircuit(file: BoardFile, resolve: Resolver): BoardCircuit {
  const parts = new Parts(resolve);
  const natural = circuitParts(file).sort((a, b) => a.ref.localeCompare(b.ref, undefined, { numeric: true }));
  const wired = natural.some((p) => p.pads.some((x) => x.net !== ''));
  for (const p of natural) parts.add(p);
  if (parts.drawn.length === 0) throw new KicadError('EMPTY_PCB');

  const members = new Map<string, { ref: string; pinId: string }[]>();
  for (const p of parts.drawn) for (const [pinId, { net }] of p.pads) if (net !== '') members.set(net, [...(members.get(net) ?? []), { ref: p.ref, pinId }]);
  const joined = [...members].filter(([, pins]) => pins.length > 1);
  const names = netNames(joined.map(([net]) => net));
  const circuit = draw(parts.drawn, joined.map(([net, pins]) => ({ name: names.get(net) as string, pins })), resolve);

  const ids = new Map(circuit.components.map((c) => [c.ref, c.id]));
  const links = parts.drawn.flatMap((p) => [...p.pads].flatMap(([pinId, { pad }]) => (ids.has(p.ref) ? [{ componentId: ids.get(p.ref) as string, pinId, pad }] : [])));
  const warnings = [
    t('La placa no traía su esquema: el circuito se ha dibujado a partir de sus conexiones.'),
    ...(wired ? [] : [t('La placa no guarda sus conexiones: las piezas están sueltas.')]),
    ...(parts.unknown.length > 0 ? [t('{0} piezas no están en el simulador: se ven y conservan sus conexiones, pero no se simulan. {1}', { 0: parts.unknown.length, 1: short(parts.unknown) })] : []),
    ...(parts.notes.length > 0 ? [t('Revisa estos valores: {0}', { 0: short(parts.notes) })] : []),
    ...(!wired || [...names.values()].includes(GROUND) ? [] : [t('El esquema no tiene tierra: añade una para poder simularlo.')]),
  ];
  return { circuit, library: [...parts.library.values()], links, warnings };
}
