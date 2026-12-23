import { measure, protectionTrips, type AnalogCircuit, type AnalogResult } from '@elab/analog';
import { formatEngineering } from '@elab/component-sdk';
import type { ComponentInstance } from '@elab/schema';
import type { Advice } from './advice';
import { t } from '../app/i18n';

/**
 * Fallas simuladas: lo que en el banco se quemaría, se quema también aquí. Tras una
 * simulación, las piezas con un aviso de daño (LED sin resistencia, resistencia que disipa
 * de más, electrolítico al revés, transistor demasiado caliente) y los fusibles que superan su corriente quedan dañadas:
 * echan humo en el lienzo y las siguientes simulaciones las tratan como un circuito
 * abierto hasta que el usuario las cambia.
 */

export type DamageKind = 'burnt' | 'blown' | 'burst' | 'tripped';

export interface Damage {
  readonly componentId: string;
  readonly kind: DamageKind;
  /** Frase corta: «D1 se quemó». */
  readonly title: string;
  readonly detail: string;
}

/** Un fusible rápido se funde al instante si un pico multiplica su corriente nominal por esto. */
export const FUSE_INSTANT_FACTOR = 10;

/** Avisos de peligro que, con los daños activados, rompen la pieza. */
const BREAKING: Readonly<Record<string, DamageKind>> = {
  'led-burn': 'burnt',
  'resistor-power': 'burnt',
  'cap-reverse': 'burst',
  overheat: 'burnt',
  overvoltage: 'burnt',
};

const VERB: Readonly<Record<DamageKind, string>> = { burnt: t('se quemó'), blown: t('se fundió'), burst: t('reventó'), tripped: t('se disparó') };

export function detectDamage(components: readonly ComponentInstance[], circuit: AnalogCircuit, result: AnalogResult, advice: readonly Advice[]): Damage[] {
  if (result.analysis === 'ac') return [];
  const byId = new Map(components.map((c) => [c.id, c]));
  const out = new Map<string, Damage>();
  // Un fusible rápido se abre antes de que lo demás se caliente: si alguno se funde, en esta
  // vuelta solo se rompen los fusibles (la siguiente simulación ya va sin ellos).
  const trips = protectionDamage(byId, circuit, result);
  if (trips.length > 0) return trips;
  const fuses = fuseDamage(byId, circuit, result);
  if (fuses.length > 0) return fuses;
  for (const a of advice) {
    if (a.severity !== 'danger' || out.has(a.componentId)) continue;
    const kind = BREAKING[a.id.slice(0, a.id.indexOf(':'))];
    if (!kind) continue;
    const ref = byId.get(a.componentId)?.ref ?? a.componentId;
    out.set(a.componentId, { componentId: a.componentId, kind, title: `${ref} ${VERB[kind]}`, detail: a.detail });
  }
  return [...out.values()];
}

/** Protecciones que actúan durante el transitorio: no se rompen, se rearman. */
function protectionDamage(byId: ReadonlyMap<string, ComponentInstance>, circuit: AnalogCircuit, result: AnalogResult): Damage[] {
  return protectionTrips(circuit, result).map(({ componentId, cause, at, amps }) => {
    const values = { 0: formatEngineering(at, 's', 2), 1: formatEngineering(amps, 'A', 3) };
    const detail = {
      short: t('Actuó a los {0} por un cortocircuito ({1}). Búscalo antes de rearmar.', values),
      overload: t('Actuó a los {0} por una sobrecarga ({1}). Quita cargas o repártelas en otro circuito.', values),
      leak: t('Actuó a los {0}: {1} se iban por tierra en vez de volver por el neutro.', values),
    }[cause];
    return { componentId, kind: 'tripped', title: `${byId.get(componentId)?.ref ?? componentId} ${VERB.tripped}`, detail };
  });
}

/** Fusibles cuya corriente eficaz supera la nominal o cuyo pico la multiplica por diez. */
function fuseDamage(byId: ReadonlyMap<string, ComponentInstance>, circuit: AnalogCircuit, result: AnalogResult): Damage[] {
  const out: Damage[] = [];
  for (const e of circuit.elements) {
    const inst = byId.get(e.componentId);
    if (e.kind !== 'R' || inst?.typeId !== 'passive.fuse') continue;
    const rating = typeof inst.props['rating'] === 'number' ? inst.props['rating'] : 0.5;
    const va = result.voltages[e.a];
    const vb = result.voltages[e.b];
    const n = Math.max(va?.length ?? 1, vb?.length ?? 1);
    const current = Float64Array.from({ length: n }, (_, i) => ((va?.[Math.min(i, (va?.length ?? 1) - 1)] ?? 0) - (vb?.[Math.min(i, (vb?.length ?? 1) - 1)] ?? 0)) / e.value);
    let rms: number;
    let peak = 0;
    for (const v of current) peak = Math.max(peak, Math.abs(v));
    if (result.analysis === 'tran' && result.axis && result.axis.length > 1) rms = measure(result.axis, current).rms;
    else rms = Math.abs(current[0] ?? 0);
    if (rms <= rating && peak <= rating * FUSE_INSTANT_FACTOR) continue;
    out.push({
      componentId: e.componentId,
      kind: 'blown',
      title: `${inst.ref} ${VERB.blown}`,
      detail: t('Le pasaron {0} y es de {1}. Busca el cortocircuito o la carga que consume de más y luego cambia el fusible.', { 0: formatEngineering(Math.max(rms, peak > rating * FUSE_INSTANT_FACTOR ? peak : rms), 'A', 3), 1: formatEngineering(rating, 'A', 3) }),
    });
  }
  return out;
}

const KEY = 'elab.damage';

/** ¿Están activadas las fallas simuladas? Por defecto sí. */
export function damageEnabled(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): boolean {
  try {
    return storage?.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

export function setDamageEnabled(on: boolean, storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage): void {
  try {
    storage?.setItem(KEY, on ? 'on' : 'off');
  } catch {
    // Sin almacenamiento (modo privado): solo dura esta sesión.
  }
}
