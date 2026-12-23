import { t } from '../../../app/i18n';
import { bandsForResistance, COLOR_INFO } from '../../tools/calculators';
import { holeName, holePhrase, holePoint } from './board';
import { isHole, type BreadboardPlan, type PlacedPart, type PlanWire, type WireEndPoint } from './plan';
import type { PartKind } from './parts';

/** Un paso del montaje: una pieza, un cable o una comprobación. */
export interface BuildStep {
  readonly id: string;
  readonly group: string;
  readonly title: string;
  readonly text: string;
  readonly tips: readonly string[];
  readonly part?: string;
  readonly wire?: string;
  /** Colores de las bandas de una resistencia, para dibujarlas. */
  readonly bands?: readonly string[];
}

export interface WireColor {
  readonly hex: string;
  readonly name: string;
}

const BLACK: WireColor = { hex: '#1f2937', name: t('Cable negro') };
const RED: WireColor = { hex: '#dc2626', name: t('Cable rojo') };
const SIGNAL: readonly WireColor[] = [
  { hex: '#eab308', name: t('Cable amarillo') },
  { hex: '#16a34a', name: t('Cable verde') },
  { hex: '#2563eb', name: t('Cable azul') },
  { hex: '#f97316', name: t('Cable naranja') },
  { hex: '#9333ea', name: t('Cable morado') },
  { hex: '#e5e7eb', name: t('Cable blanco') },
  { hex: '#92400e', name: t('Cable marrón') },
  { hex: '#6b7280', name: t('Cable gris') },
];

/** Negro para tierra, rojo para la alimentación y un color por red para las señales. */
export function wireColors(plan: BreadboardPlan): ReadonlyMap<string, WireColor> {
  const signals = [...new Set(plan.wires.filter((w) => w.kind === 'signal' || w.kind === 'level').map((w) => w.net))];
  return new Map(
    plan.wires.map((w) => {
      if (w.kind === 'ground') return [w.id, BLACK];
      if (w.kind === 'plus') return [w.id, RED];
      return [w.id, SIGNAL[signals.indexOf(w.net) % SIGNAL.length] ?? BLACK];
    }),
  );
}

/** Código impreso en un condensador cerámico: «104» son 100 nF. */
export function ceramicCode(farads: number): string | null {
  const pf = farads * 1e12;
  if (!(pf >= 1) || pf > 99e7) return null;
  if (pf < 10) return String(Math.round(pf * 10) / 10);
  const exp = Math.floor(Math.log10(pf)) - 1;
  const digits = pf / 10 ** exp;
  return Math.abs(digits - Math.round(digits)) > 0.01 || exp > 7 ? null : `${Math.round(digits)}${exp}`;
}

const numberProp = (p: PlacedPart, key: string): number => {
  const v = p.part.inst.props[key] ?? p.part.def.properties.find((d) => d.key === key)?.default;
  return typeof v === 'number' ? v : 0;
};

const GROUP: Readonly<Record<PartKind, string>> = { chip: t('Integrados'), axial: t('Piezas tumbadas'), small: t('Piezas pequeñas'), transistor: t('Transistores y reguladores'), control: t('Mandos y zumbadores') };
const PART_ORDER: readonly PartKind[] = ['axial', 'small', 'transistor', 'control'];

const pinLabel = (p: PlacedPart, id: string): string => p.part.def.pins.find((d) => d.id === id)?.label ?? id;

function partStep(plan: BreadboardPlan, p: PlacedPart): BuildStep {
  const { part, legs, body } = p;
  const at = (pin: string): string => holeName(legs.find((l) => l.pin === pin)?.hole ?? { board: 0, row: '?', col: 0 }, plan.board);
  const tips: string[] = [];
  let bands: string[] | undefined;
  let text = legs.map((l) => t('{0} en {1}', { 0: pinLabel(p, l.pin), 1: holeName(l.hole, plan.board) })).join(' · ');
  const [a, b] = legs;
  switch (body.style) {
    case 'dip': {
      const low = Math.max(...legs.map((l) => holePoint(l.hole).y));
      const [first] = legs.filter((l) => holePoint(l.hole).y === low).sort((m, l) => m.hole.col - l.hole.col);
      text = t('Ponlo a caballo del canal central, con la muesca hacia la izquierda y la patilla 1 en {0}. Tiene {1} patillas.', { 0: first ? holeName(first.hole, plan.board) : '', 1: legs.length });
      tips.push(t('Endereza las patillas contra la mesa y empuja por los dos lados a la vez para no doblarlas.'));
      if (part.chip) {
        tips.push(t('Hace de {0} del esquema.', { 0: part.chip.units.join(', ') }));
        if (part.chip.idle.length > 0) tips.push(t('Lleva también a tierra las entradas que sobran (patillas {0}): al aire captan ruido y calientan el chip.', { 0: part.chip.idle.join(', ') }));
      }
      if (part.inst.typeId === 'analog.opamp') tips.push(t('Vale cualquier operacional sencillo de 8 patillas, como el TL071 o el 741.'));
      break;
    }
    case 'seven-segment':
      text = t('Ponlo a caballo del canal, derecho, con el punto decimal abajo a la derecha: la patilla {0} va en {1} y la {2} en {3}.', { 0: 'e', 1: at('e'), 2: 'g', 3: at('g') });
      break;
    case 'resistor': {
      text = t('Dobla las patillas y pínchalas en {0} y {1}. Da igual el sentido.', { 0: a ? holeName(a.hole, plan.board) : '', 1: b ? holeName(b.hole, plan.board) : '' });
      const colors = bandsForResistance(numberProp(p, 'resistance'), 4, 5);
      if (colors) {
        bands = colors.map((c) => COLOR_INFO[c].hex);
        tips.push(t('Bandas: {0}.', { 0: colors.map((c) => COLOR_INFO[c].name.toLowerCase()).join(', ') }));
      }
      break;
    }
    case 'led':
      if (legs.length === 2) text = t('La patilla larga (+) en {0} y la corta (−, lado plano) en {1}.', { 0: at('A'), 1: at('K') });
      else tips.push(t('La patilla más larga es la común.'));
      break;
    case 'diode':
    case 'glass-diode':
      text = t('El lado de la banda (cátodo) en {0} y el otro en {1}.', { 0: at('K'), 1: at('A') });
      break;
    case 'electrolytic':
      text = t('La patilla larga (+) en {0} y la de la franja (−) en {1}.', { 0: at('+'), 1: at('-') });
      tips.push(t('Al revés puede reventar: míralo dos veces.'));
      break;
    case 'buzzer':
      text = t('El + en {0} y el − en {1}.', { 0: at('+'), 1: at('-') });
      break;
    case 'disc': {
      text = t('Una patilla en {0} y la otra en {1}. Da igual el sentido.', { 0: a ? holeName(a.hole, plan.board) : '', 1: b ? holeName(b.hole, plan.board) : '' });
      const code = part.inst.typeId === 'passive.capacitor' ? ceramicCode(numberProp(p, 'capacitance')) : null;
      if (code) tips.push(t('Suele llevar impreso «{0}».', { 0: code }));
      break;
    }
    case 'ldr':
    case 'inductor':
      text = t('Una patilla en {0} y la otra en {1}. Da igual el sentido.', { 0: a ? holeName(a.hole, plan.board) : '', 1: b ? holeName(b.hole, plan.board) : '' });
      break;
    case 'button':
      text = t('Ponlo a caballo del canal, con dos patas en cada mitad: {0}.', { 0: legs.map((l) => holeName(l.hole, plan.board)).join(', ') });
      tips.push(t('Si parece siempre pulsado, está girado 90°: sácalo y gíralo.'));
      break;
    case 'slide-switch':
      tips.push(t('Se usan la pata del medio y una de los lados; la tercera queda libre.'));
      break;
    case 'to92':
    case 'to220': {
      const side = (body.mark?.y ?? 1) > 0 ? t('hacia abajo (hacia la fila j)') : t('hacia arriba (hacia la fila a)');
      text = `${body.style === 'to92' ? t('Con la cara plana {0}.', { 0: side }) : t('Con la cara del rótulo {0}.', { 0: side })} ${text}`;
      tips.push(t('El orden de las patillas cambia entre fabricantes: compruébalo en la hoja de datos de tu {0}.', { 0: part.value || part.name }));
      break;
    }
    default:
  }
  return { id: `p:${part.id}`, group: GROUP[part.kind], title: [part.ref, part.name, part.kind === 'chip' && part.chip ? '' : part.value].filter(Boolean).join(' · '), text, tips, part: part.id, ...(bands ? { bands } : {}) };
}

const endName = (plan: BreadboardPlan, e: WireEndPoint, phrase = false): string => {
  if (isHole(e)) return (phrase ? holePhrase : holeName)(e.hole, plan.board);
  const x = plan.bench.externals.find((k) => k.id === e.external);
  return `${x?.ref ?? ''} ${x?.pins.find((p) => p.id === e.pin)?.label ?? e.pin}`;
};

/** Lo que une un cable, con los nombres del esquema: «R1 y Q1». */
function joins(plan: BreadboardPlan, w: PlanWire): string {
  const refs = [...new Set([...plan.parts.flatMap((p) => p.legs.filter((l) => l.net === w.net).map((l) => (p.part.chip ? (l.pin.split('.')[0] ?? '') : p.part.ref))), ...plan.bench.externals.filter((x) => x.pins.some((p) => p.net === w.net)).map((x) => x.ref)])];
  return refs.length > 6 ? `${refs.slice(0, 6).join(', ')}…` : refs.join(', ');
}

function wireStep(plan: BreadboardPlan, w: PlanWire, colors: ReadonlyMap<string, WireColor>, group: string): BuildStep {
  const color = colors.get(w.id) ?? BLACK;
  const a = endName(plan, w.a);
  const b = endName(plan, w.b);
  const tips: string[] = [];
  let text = t('Une {0} con {1}.', { 0: endName(plan, w.a, true), 1: endName(plan, w.b, true) });
  if (w.link) text = `${text} ${t('Une los dos raíles para que tengan la misma tensión.')}`;
  else if (w.level) text = t('{0} vale {1}: cable entre {2} y {3}. Para cambiarla, pasa ese extremo al otro raíl (+ es 1, − es 0).', { 0: w.level.ref, 1: w.level.high ? 1 : 0, 2: a, 3: endName(plan, w.b, true) });
  else if (w.kind === 'signal') tips.push(t('Es la conexión del esquema entre {0}.', { 0: joins(plan, w) }));
  return { id: `w:${w.id}`, group, title: `${color.name}: ${a} → ${b}`, text, tips, wire: w.id };
}

const colOf = (w: PlanWire): number => (isHole(w.a) ? w.a.hole.board * 100 + w.a.hole.col : 0);

/**
 * El orden de quien monta a mano: chips, cables cortos pegados a la placa, piezas de la más
 * baja a la más alta, placas y módulos, repaso sin tensión y, lo último, la alimentación.
 */
export function buildSteps(plan: BreadboardPlan): BuildStep[] {
  const colors = wireColors(plan);
  const left = (p: PlacedPart): number => Math.min(...p.legs.map((l) => l.hole.board * 100 + l.hole.col));
  const parts = [...plan.parts].sort((a, b) => left(a) - left(b));
  const supply = new Set(plan.bench.externals.filter((x) => x.role === 'supply').map((x) => x.id));
  const outside = (w: PlanWire): string[] => [w.a, w.b].flatMap((e) => (isHole(e) ? [] : [e.external]));
  const inner = plan.wires.filter((w) => outside(w).length === 0);
  const rank = (w: PlanWire): number => ['ground', 'plus', 'signal', 'level'].indexOf(w.kind) + (w.link ? 0 : 0.5);
  const steps: BuildStep[] = parts.filter((p) => p.part.kind === 'chip').map((p) => partStep(plan, p));
  for (const w of [...inner].sort((a, b) => rank(a) - rank(b) || colOf(a) - colOf(b))) steps.push(wireStep(plan, w, colors, t('Cables de la placa')));
  for (const kind of PART_ORDER) for (const p of parts.filter((q) => q.part.kind === kind)) steps.push(partStep(plan, p));
  for (const x of plan.bench.externals.filter((k) => k.role !== 'supply')) {
    for (const w of plan.wires.filter((k) => outside(k)[0] === x.id && !outside(k).some((id) => supply.has(id)))) {
      const step = wireStep(plan, w, colors, `${x.ref} · ${x.name}`);
      steps.push(x.role === 'board' ? { ...step, tips: [...step.tips, t('Con la placa desenchufada del USB.')] } : step);
    }
  }
  const polar = plan.parts.filter((p) => p.body.mark).map((p) => p.part.ref);
  steps.push({
    id: 'check',
    group: t('Repaso'),
    title: t('Repasa antes de dar tensión'),
    text: t('Con todo desconectado, mide continuidad con el multímetro entre los raíles + y −: no debe pitar.'),
    tips: [
      ...(polar.length > 0 ? [t('Comprueba la orientación de {0}.', { 0: polar.join(', ') })] : []),
      t('Tira con suavidad de cada pieza: si sale sola, no hacía contacto.'),
      ...(plan.board.size === 830 ? [t('En algunas placas de 830 puntos los raíles están cortados por la mitad (la línea de color se interrumpe): únelos con un cable.')] : []),
    ],
  });
  const power = plan.wires.filter((w) => outside(w).some((id) => supply.has(id)));
  // El negativo se conecta antes que el positivo.
  for (const w of power.sort((a, b) => rank(a) - rank(b))) steps.push(wireStep(plan, w, colors, t('Alimentación y señales')));
  steps.push({
    id: 'run',
    group: t('Prueba'),
    title: t('Enciende y compara con el simulador'),
    text: t('Da tensión. Si algo se calienta o huele, desconecta al momento y vuelve al repaso.'),
    tips: plan.bench.probes.map((p) => {
      const where = p.pins.map((pin) => {
        const leg = plan.parts.flatMap((q) => q.legs).find((l) => l.net === pin.net);
        const wire = plan.wires.find((w) => w.net === pin.net);
        const end = wire && [wire.a, wire.b].find(isHole);
        const hole = leg?.hole ?? end?.hole;
        return `${pin.label} → ${hole ? t('columna de {0}', { 0: holeName(hole, plan.board) }) : '?'}`;
      });
      return t('Para medir lo mismo que {0}: {1}.', { 0: p.ref, 1: where.join(', ') });
    }),
  });
  return steps;
}
