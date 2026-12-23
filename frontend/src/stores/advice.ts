import { GROUND, SCR_MODELS, SHUTDOWN_TEMPERATURE, TRIAC_MODELS, diodeCurrent, type AnalogCircuit, type AnalogResult, type Element, type HeatOutcome } from '@elab/analog';
import { formatEngineering } from '@elab/component-sdk';
import type { ComponentInstance } from '@elab/schema';
import { mainsWarnings } from './installation';
import { LED_MAX_CURRENT } from './simulation';
import { DEFAULT_AMBIENT, formatJunction, thermalReport, type ThermalRow } from './thermal';
import { t } from '../app/i18n';

/**
 * Avisos didácticos tras una simulación: lo que en un montaje real se rompería o
 * funcionaría mal (un LED sin resistencia, una pieza al revés, un cortocircuito...),
 * explicado en una frase y con el tutorial de la Academia que enseña a evitarlo.
 * Solo leen el resultado; no cambian el circuito ni la simulación.
 */

export interface Advice {
  /** Clave estable para React y para las pruebas. */
  readonly id: string;
  /** `danger`: la pieza se dañaría. `warning`: no funcionará como se espera. */
  readonly severity: 'danger' | 'warning';
  readonly componentId: string;
  readonly title: string;
  readonly detail: string;
  readonly tutorial: { readonly id: string; readonly title: string };
}

/** Potencia de una resistencia de carbón típica (1/4 W). */
export const RESISTOR_POWER = 0.25;
/** Corriente a partir de la cual una fuente de laboratorio entra en limitación. */
export const SOURCE_MAX_CURRENT = 1;
/** Lo que puede dar el pin 5 V de una placa Arduino alimentada por USB. */
export const BOARD_MAX_CURRENT = 0.5;
/** Tensión inversa que ya indica una pieza polarizada conectada al revés. */
const REVERSE_VOLTS = 0.5;

const TUTORIALS = {
  leds: { id: 'leds', title: 'LEDs' },
  ohm: { id: 'ley-de-ohm', title: t('Ley de Ohm') },
  basics: { id: 'voltaje-corriente-resistencia', title: t('Voltaje, corriente y resistencia') },
  capacitors: { id: 'capacitores', title: 'Capacitores' },
  transistors: { id: 'transistores', title: t('Transistores') },
} as const;

const SEVERITY_ORDER = { danger: 0, warning: 1 } as const;

export function adviseCircuit(components: readonly ComponentInstance[], circuit: AnalogCircuit, result: AnalogResult, ambient: number = DEFAULT_AMBIENT, heat: HeatOutcome | null = null): Advice[] {
  if (result.analysis === 'ac') return [];
  const byId = new Map(components.map((c) => [c.id, c]));
  const ctx: Ctx = { circuit, result, byId, typeOf: (id) => byId.get(id)?.typeId ?? '', refOf: (id) => byId.get(id)?.ref ?? id };
  const out = [...ledAdvice(ctx), ...resistorAdvice(ctx), ...sourceAdvice(ctx), ...electrolyticAdvice(ctx), ...batteryAdvice(ctx), ...blockingAdvice(ctx), ...installationAdvice(ctx), ...thermalAdvice(thermalReport(components, circuit, result, ambient, heat))];
  return out.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
}

interface Ctx {
  readonly circuit: AnalogCircuit;
  readonly result: AnalogResult;
  readonly byId: ReadonlyMap<string, ComponentInstance>;
  readonly typeOf: (componentId: string) => string;
  readonly refOf: (componentId: string) => string;
}

/** Valores de la tensión de una red en cada instante (uno solo en un punto de operación). */
function volts(ctx: Ctx, net: string): ArrayLike<number> {
  if (net === GROUND) return ZERO;
  return ctx.result.voltages[net] ?? ZERO;
}
const ZERO = new Float64Array(1);

function samples(ctx: Ctx): number {
  const first = Object.values(ctx.result.voltages)[0];
  return Math.max(1, first?.length ?? 1);
}

/** Máximo de f(i) en todos los instantes, ignorando valores no finitos. */
function peak(n: number, f: (i: number) => number): number {
  let best = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < n; i++) {
    const v = f(i);
    if (Number.isFinite(v) && v > best) best = v;
  }
  return best;
}

const at = (values: ArrayLike<number>, i: number): number => values[Math.min(i, values.length - 1)] ?? 0;

/** Avisos de una instalación eléctrica tras un transitorio. */
function installationAdvice(ctx: Ctx): Advice[] {
  const titles = { overvoltage: t('{0} recibe demasiada tensión'), 'live-chassis': t('La carcasa de {0} tiene tensión'), overload: t('{0} está sobrecargado') } as const;
  return mainsWarnings(ctx.circuit, ctx.result).map(({ kind, componentId, detail }) => ({
    id: `${kind}:${componentId}`,
    severity: kind === 'overload' ? 'warning' : 'danger',
    componentId,
    title: titles[kind].replace('{0}', ctx.refOf(componentId)),
    detail,
    tutorial: kind === 'overvoltage' ? TUTORIALS.ohm : TUTORIALS.basics,
  }));
}

function ledAdvice(ctx: Ctx): Advice[] {
  const out: Advice[] = [];
  const n = samples(ctx);
  const diodes = ctx.circuit.elements.filter((e): e is Extract<Element, { kind: 'D' }> => e.kind === 'D' && ctx.typeOf(e.componentId) === 'semiconductor.led');
  for (const d of diodes) {
    const ref = ctx.refOf(d.componentId);
    const va = volts(ctx, d.a);
    const vk = volts(ctx, d.k);
    const current = peak(n, (i) => diodeCurrent(d.model, at(va, i) - at(vk, i)));
    const reverse = peak(n, (i) => at(vk, i) - at(va, i));
    if (current > LED_MAX_CURRENT) {
      const limited = hasSeriesResistor(ctx, d);
      out.push({
        id: `led-burn:${d.componentId}`,
        severity: 'danger',
        componentId: d.componentId,
        title: t('{0} se quemaría', { 0: ref }),
        detail: limited
          ? t('Le pasan {0} y un LED aguanta unos {1}. Aumenta la resistencia en serie: R = (V − Vf) / 0,015 A da unos 15 mA.', { 0: formatEngineering(current, 'A', 3), 1: formatEngineering(LED_MAX_CURRENT, 'A') })
          : t('Falta la resistencia en serie: le pasan {0} y un LED aguanta unos {1}. Con 5 V, una de 220 Ω lo deja en unos 13 mA.', { 0: formatEngineering(current, 'A', 3), 1: formatEngineering(LED_MAX_CURRENT, 'A') }),
        tutorial: TUTORIALS.leds,
      });
    } else if (reverse > REVERSE_VOLTS && current < 1e-4) {
      out.push({
        id: `led-reverse:${d.componentId}`,
        severity: 'warning',
        componentId: d.componentId,
        title: t('{0} está al revés', { 0: ref }),
        detail: t('Tiene {0} en inversa y no se enciende. Gíralo: la patilla larga (ánodo, +) va hacia el positivo.', { 0: formatEngineering(reverse, 'V', 3) }),
        tutorial: TUTORIALS.leds,
      });
    }
  }
  return out;
}

/** ¿Hay alguna resistencia (de otra pieza) unida a una de las dos patillas del LED? */
function hasSeriesResistor(ctx: Ctx, d: Extract<Element, { kind: 'D' }>): boolean {
  return ctx.circuit.elements.some((e) => e.kind === 'R' && e.componentId !== d.componentId && [e.a, e.b].some((net) => net !== GROUND && (net === d.a || net === d.k)));
}

function resistorAdvice(ctx: Ctx): Advice[] {
  const out: Advice[] = [];
  const n = samples(ctx);
  for (const e of ctx.circuit.elements) {
    if (e.kind !== 'R' || ctx.typeOf(e.componentId) !== 'passive.resistor') continue;
    const va = volts(ctx, e.a);
    const vb = volts(ctx, e.b);
    const power = peak(n, (i) => (at(va, i) - at(vb, i)) ** 2 / e.value);
    if (power <= RESISTOR_POWER) continue;
    out.push({
      id: `resistor-power:${e.componentId}`,
      severity: 'danger',
      componentId: e.componentId,
      title: t('{0} se calentaría demasiado', { 0: ctx.refOf(e.componentId) }),
      detail: t('Disipa {0} y una resistencia normal es de 1/4 W. Usa un valor mayor o una de más potencia (P = V² / R).', { 0: formatEngineering(power, 'W', 3) }),
      tutorial: TUTORIALS.ohm,
    });
  }
  return out;
}

function sourceAdvice(ctx: Ctx): Advice[] {
  const out: Advice[] = [];
  const seen = new Set<string>();
  for (const e of ctx.circuit.elements) {
    if (e.kind !== 'V' || seen.has(e.componentId)) continue;
    const type = ctx.typeOf(e.componentId);
    const board = type.startsWith('board.');
    if (type !== 'power.dc-voltage' && !board) continue;
    const values = ctx.result.currents[e.name];
    if (!values) continue;
    const limit = board ? BOARD_MAX_CURRENT : SOURCE_MAX_CURRENT;
    const current = peak(values.length, (i) => Math.abs(values[i] ?? 0));
    if (current <= limit) continue;
    seen.add(e.componentId);
    const ref = ctx.refOf(e.componentId);
    out.push({
      id: `source-current:${e.componentId}`,
      severity: 'danger',
      componentId: e.componentId,
      title: t('Corriente excesiva en {0}', { 0: ref }),
      detail: board
        ? t('La placa entrega {0} y por USB no da más de {1}. ¿Hay un cortocircuito entre 5 V y GND, o una carga sin resistencia?', { 0: formatEngineering(current, 'A', 3), 1: formatEngineering(BOARD_MAX_CURRENT, 'A') })
        : t('{0} entrega {1}. Una corriente así suele ser un cortocircuito: revisa que ningún cable una + con − sin pasar por una carga.', { 0: ref, 1: formatEngineering(current, 'A', 3) }),
      tutorial: TUTORIALS.basics,
    });
  }
  return out;
}

function electrolyticAdvice(ctx: Ctx): Advice[] {
  const out: Advice[] = [];
  const n = samples(ctx);
  for (const e of ctx.circuit.elements) {
    if (e.kind !== 'C' || ctx.typeOf(e.componentId) !== 'passive.capacitor-electrolytic') continue;
    const vp = volts(ctx, e.a);
    const vm = volts(ctx, e.b);
    const reverse = peak(n, (i) => at(vm, i) - at(vp, i));
    if (reverse <= REVERSE_VOLTS) continue;
    out.push({
      id: `cap-reverse:${e.componentId}`,
      severity: 'danger',
      componentId: e.componentId,
      title: t('{0} está al revés', { 0: ctx.refOf(e.componentId) }),
      detail: t('Un condensador electrolítico con {0} en inversa se hincha y puede reventar. La franja (−) va hacia el negativo.', { 0: formatEngineering(reverse, 'V', 3) }),
      tutorial: TUTORIALS.capacitors,
    });
  }
  return out;
}

/** Corriente de carga (A) por debajo de la cual una pila no recargable no lo nota. */
const LEAKAGE = 1e-3;

/** Baterías a las que se les pide demasiado, que se cargan sin poder o que ya están agotadas. */
function batteryAdvice(ctx: Ctx): Advice[] {
  return (ctx.circuit.supplies ?? []).flatMap((s): Advice[] => {
    const values = ctx.result.currents[s.element];
    if (!s.battery || !values) return [];
    const [componentId, ref] = [s.componentId, ctx.refOf(s.componentId)];
    const [plus, minus] = [volts(ctx, s.plus), volts(ctx, s.minus)];
    // Convenio SPICE: negativa cuando la batería entrega.
    const out = peak(values.length, (i) => -(values[i] ?? 0));
    const charging = peak(values.length, (i) => values[i] ?? 0);
    const lowest = -peak(values.length, (i) => at(minus, i) - at(plus, i));
    const list: Advice[] = [];
    if (out > s.battery.maxCurrent) {
      list.push({
        id: `battery-current:${componentId}`,
        severity: 'danger',
        componentId,
        title: t('A {0} se le pide demasiada corriente', { 0: ref }),
        detail: t('Entrega {0} y una así aguanta unos {1} seguidos: se calentaría y duraría mucho menos. Usa una batería mayor, varias en paralelo o una carga que gaste menos.', { 0: formatEngineering(out, 'A', 3), 1: formatEngineering(s.battery.maxCurrent, 'A', 3) }),
        tutorial: TUTORIALS.basics,
      });
    } else if (lowest < s.battery.cutoff && charging < LEAKAGE) {
      list.push({
        id: `battery-empty:${componentId}`,
        severity: 'warning',
        componentId,
        title: t('{0} está agotada', { 0: ref }),
        detail: t('Baja a {0}; por debajo de {1} se da por gastada. Cámbiala, recárgala o sube su carga inicial.', { 0: formatEngineering(lowest, 'V', 3), 1: formatEngineering(s.battery.cutoff, 'V', 3) }),
        tutorial: TUTORIALS.basics,
      });
    }
    if (charging > LEAKAGE && !s.battery.rechargeable) {
      list.push({
        id: `battery-charge:${componentId}`,
        severity: 'danger',
        componentId,
        title: t('{0} no es recargable', { 0: ref }),
        detail: t('Le entran {0}. Una pila de un solo uso que se carga se calienta y puede reventar: usa una recargable o pon un diodo en serie que lo impida.', { 0: formatEngineering(charging, 'A', 3) }),
        tutorial: TUTORIALS.basics,
      });
    }
    return list;
  });
}

/** Tiristores y triacs que soportan más tensión de la que bloquean. */
function blockingAdvice(ctx: Ctx): Advice[] {
  const n = samples(ctx);
  return [...ctx.byId.values()].flatMap((c): Advice[] => {
    const triac = c.typeId === 'semiconductor.triac';
    if (!triac && c.typeId !== 'semiconductor.thyristor') return [];
    const contact = ctx.circuit.elements.find((e) => e.kind === 'D' && e.componentId === c.id && ctx.circuit.elements.some((g) => g.kind === 'G' && g.a === e.k));
    const channel = ctx.circuit.elements.find((e): e is Extract<Element, { kind: 'G' }> => e.kind === 'G' && contact?.kind === 'D' && e.a === contact.k);
    const model = (triac ? TRIAC_MODELS : SCR_MODELS)[String(c.props['model'] ?? (triac ? 'BT136' : 'BT151'))];
    if (contact?.kind !== 'D' || !channel || !model) return [];
    const [a, k] = [volts(ctx, contact.a), volts(ctx, channel.b)];
    const highest = peak(n, (i) => Math.abs(at(a, i) - at(k, i)));
    if (highest <= model.blocking) return [];
    return [
      {
        id: `blocking:${c.id}`,
        severity: 'danger',
        componentId: c.id,
        title: t('{0} no aguanta esa tensión', { 0: c.ref }),
        detail: t('Recibe {0} y bloquea hasta {1}: se dispararía solo o se rompería. Usa uno de más tensión.', { 0: formatEngineering(highest, 'V', 3), 1: formatEngineering(model.blocking, 'V', 3) }),
        tutorial: TUTORIALS.transistors,
      },
    ];
  });
}

/** Transistores, diodos y reguladores cuya unión superaría su temperatura máxima. */
function thermalAdvice(rows: readonly ThermalRow[]): Advice[] {
  return rows
    .filter((r) => r.state === 'over')
    .map((r) => {
      const tutorial = TUTORIALS.transistors;
      if (r.level !== null) {
        return {
          id: `thermal-shutdown:${r.componentId}`,
          severity: 'danger',
          componentId: r.componentId,
          title: t('{0} se protege del calor', { 0: r.ref }),
          detail: `${t('Al llegar a {0} °C se apaga y se enciende sin parar: de media da el {1} % de su tensión.', { 0: SHUTDOWN_TEMPERATURE, 1: Math.round(r.level * 100) })} ${coolingHint(r)}`,
          tutorial,
        };
      }
      const heat = r.runaway
        ? t('En frío se quedaría en {0} °C, pero al calentarse conduce más y eso la calienta todavía más, sin parar (embalamiento térmico).', { 0: Math.round(r.cold ?? 0) })
        : t('Disipa {0} y su unión llegaría a {1}; el máximo es {2} °C.', { 0: formatEngineering(r.watts, 'W', 3), 1: formatJunction(r.junction), 2: r.package.maxJunction });
      return {
        id: `${r.package.selfProtected ? 'thermal-shutdown' : 'overheat'}:${r.componentId}`,
        severity: 'danger',
        componentId: r.componentId,
        title: r.package.selfProtected ? t('{0} se apagaría por exceso de calor', { 0: r.ref }) : t('{0} se sobrecalentaría', { 0: r.ref }),
        detail: `${heat} ${coolingHint(r)}`,
        tutorial,
      };
    });
}

/** Qué hacer para que la pieza trabaje con margen. */
export function coolingHint(r: Pick<ThermalRow, 'heatsinkNeeded' | 'runaway'>): string {
  if (r.runaway) return t('Limita su corriente; en un transistor bipolar, con una resistencia en el emisor.');
  if (r.heatsinkNeeded === null) return t('No necesita disipador.');
  if (r.heatsinkNeeded < MIN_HEATSINK) return t('Ningún disipador basta: reduce la corriente o la caída de tensión, o usa una pieza de más potencia.');
  return t('Necesita un disipador de {0} °C/W o menos.', { 0: Number(r.heatsinkNeeded.toPrecision(2)) });
}

/** Un disipador mejor que este (°C/W) ya necesita ventilador. */
const MIN_HEATSINK = 1;
