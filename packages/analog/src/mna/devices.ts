import type { BjtModel, MosModel } from '../ir.js';
import { VT } from '../models.js';

/**
 * Ecuaciones de los dispositivos no lineales de tres o más terminales, escritas igual que
 * en ngspice (bjtload.c y mos1load.c con los parámetros que usa el catálogo) para que el
 * solver MNA y ngspice resuelvan el mismo circuito. Todas las tensiones van «ajustadas a
 * la polaridad»: en un PNP o un canal P se multiplican por −1.
 */

/** GMIN de ngspice en paralelo con cada unión. */
export const DEVICE_GMIN = 1e-12;
const MAX_EXP_ARG = 709;

/** Corriente y conductancia de una unión PN ideal (Shockley con la cola inversa de SPICE). */
function junction(is: number, vt: number, v: number): { readonly i: number; readonly g: number } {
  if (v >= -3 * vt) {
    const ev = Math.exp(Math.min(v / vt, MAX_EXP_ARG));
    return { i: is * (ev - 1), g: (is * ev) / vt };
  }
  const arg = (3 * vt) / (v * Math.E);
  const arg3 = arg * arg * arg;
  return { i: -is * (1 + arg3), g: (is * 3 * arg3) / v };
}

/** Corrientes de colector y base de un BJT y sus derivadas respecto a vbe y vbc. */
export interface BjtPoint {
  readonly ic: number;
  readonly ib: number;
  readonly dic: readonly [number, number];
  readonly dib: readonly [number, number];
}

export function bjtEval(m: BjtModel, vbe: number, vbc: number): BjtPoint {
  const vt = bjtVt(m);
  const be = junction(m.is, vt, vbe);
  const bc = junction(m.is, vt, vbc);
  const ic = be.i - bc.i - bc.i / m.br - DEVICE_GMIN * vbc;
  const ib = be.i / m.bf + DEVICE_GMIN * vbe + bc.i / m.br + DEVICE_GMIN * vbc;
  return {
    ic,
    ib,
    dic: [be.g, -bc.g - bc.g / m.br - DEVICE_GMIN],
    dib: [be.g / m.bf + DEVICE_GMIN, bc.g / m.br + DEVICE_GMIN],
  };
}

/** Tensión térmica de las uniones: NF·kT/q. */
export const bjtVt = (m: BjtModel): number => (m.nf ?? 1) * VT;

/** Tensión crítica de una unión (para la limitación pnjlim). */
export const bjtVcrit = (m: BjtModel): number => bjtVt(m) * Math.log(bjtVt(m) / (Math.SQRT2 * m.is));

/** Corriente de drenador del canal en modo directo (vds ≥ 0) y sus derivadas. */
/** Umbral ajustado a la polaridad (positivo en un MOSFET de acumulación de cualquier canal). */
export const mosVon = (m: MosModel): number => (m.polarity === 'pmos' ? -m.vto : m.vto);

function channel(m: MosModel, vgs: number, vds: number): { readonly i: number; readonly gm: number; readonly gds: number } {
  const vgst = vgs - mosVon(m);
  if (vgst <= 0) return { i: 0, gm: 0, gds: 0 };
  const k = 1 + m.lambda * vds;
  if (vgst <= vds) return { i: 0.5 * m.kp * vgst * vgst * k, gm: m.kp * vgst * k, gds: 0.5 * m.lambda * m.kp * vgst * vgst };
  return {
    i: m.kp * vds * (vgst - 0.5 * vds) * k,
    gm: m.kp * vds * k,
    gds: m.kp * (vgst - vds) * k + m.lambda * m.kp * vds * (vgst - 0.5 * vds),
  };
}

/** Corriente que entra por el drenador (canal más unión sustrato-drenador) y sus derivadas respecto a vgs y vds. */
export interface MosPoint {
  readonly id: number;
  readonly did: readonly [number, number];
}

export function mosEval(m: MosModel, vgs: number, vds: number): MosPoint {
  let i: number;
  let dg: number;
  let dd: number;
  if (vds >= 0) {
    const c = channel(m, vgs, vds);
    i = c.i;
    dg = c.gm;
    dd = c.gds;
  } else {
    // Modo inverso: drenador y fuente intercambian su papel.
    const c = channel(m, vgs - vds, -vds);
    i = -c.i;
    dg = -c.gm;
    dd = c.gm + c.gds;
  }
  // Unión sustrato (= fuente) a drenador, con vbd = −vds.
  const vbd = -vds;
  let cbd: number;
  let gbd: number;
  if (vbd <= 0) {
    gbd = m.is / VT + DEVICE_GMIN;
    cbd = gbd * vbd;
  } else {
    const ev = Math.exp(Math.min(vbd / VT, MAX_EXP_ARG));
    gbd = (m.is * ev) / VT + DEVICE_GMIN;
    cbd = m.is * (ev - 1) + DEVICE_GMIN * vbd;
  }
  return { id: i - cbd, did: [dg, dd + gbd] };
}

/** Limitación de vgs entre iteraciones (DEVfetlim de SPICE). */
export function fetlim(vnew: number, vold: number, vto: number): number {
  const vtsthi = Math.abs(2 * (vold - vto)) + 2;
  const vtstlo = Math.abs(vold - vto) + 1;
  const vtox = vto + 3.5;
  const delv = vnew - vold;
  if (vold >= vto) {
    if (vold >= vtox) {
      if (delv <= 0) return vnew >= vtox ? (-delv > vtstlo ? vold - vtstlo : vnew) : Math.max(vnew, vto + 2);
      return delv >= vtsthi ? vold + vtsthi : vnew;
    }
    return delv <= 0 ? Math.max(vnew, vto - 0.5) : Math.min(vnew, vto + 4);
  }
  if (delv <= 0) return -delv > vtsthi ? vold - vtsthi : vnew;
  const vtemp = vto + 0.5;
  if (vnew > vtemp) return vtemp;
  return delv > vtstlo ? vold + vtstlo : vnew;
}

/** Limitación de vds entre iteraciones (DEVlimvds de SPICE). */
export function limvds(vnew: number, vold: number): number {
  if (vold >= 3.5) return vnew > vold ? Math.min(vnew, 3 * vold + 2) : vnew < 3.5 ? Math.max(vnew, 2) : vnew;
  return vnew > vold ? Math.min(vnew, 4) : Math.max(vnew, -0.5);
}

/** Mitad mínima de la alimentación de un operacional (evita dividir por cero sin alimentar). */
export const OPAMP_MIN_HALF = 1e-3;

/** Salida de un operacional y sus derivadas respecto a v+, v−, Vcc y Vee. */
export interface OpampPoint {
  readonly v: number;
  readonly d: readonly [number, number, number, number];
}

export function opampEval(gain: number, vp: number, vn: number, vcc: number, vee: number): OpampPoint {
  const mid = (vcc + vee) / 2;
  const rawHalf = (vcc - vee) / 2;
  const half = Math.max(rawHalf, OPAMP_MIN_HALF);
  const u = (gain * (vp - vn)) / half;
  const th = Math.tanh(u);
  const sech2 = 1 - th * th;
  const dIn = gain * sech2;
  // d(h·tanh(A·Δ/h))/dh = tanh(u) − u·sech²(u); h solo depende de la alimentación si no está recortada.
  const dHalf = rawHalf > OPAMP_MIN_HALF ? th - u * sech2 : 0;
  return { v: mid + half * th, d: [dIn, -dIn, 0.5 + 0.5 * dHalf, 0.5 - 0.5 * dHalf] };
}

/** Valor y pendiente de una tabla lineal a trozos, constante fuera de sus extremos. */
export function tableEval(points: readonly (readonly [number, number])[], x: number): { readonly v: number; readonly d: number } {
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return { v: 0, d: 0 };
  if (x <= first[0]) return { v: first[1], d: 0 };
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1] ?? first;
    const [x1, y1] = points[i] ?? last;
    if (x > x1) continue;
    const d = (y1 - y0) / (x1 - x0);
    return { v: y0 + d * (x - x0), d };
  }
  return { v: last[1], d: 0 };
}

/** Argumento máximo de la sigmoide de un contacto controlado (igual en la fuente B de ngspice). */
export const SWITCH_ARG_LIMIT = 40;

/** Corriente de una conductancia controlada (elemento G) y sus derivadas respecto a vab y vc. */
export interface SwitchPoint {
  readonly i: number;
  readonly d: readonly [number, number];
}

export function switchEval(e: { readonly gOn: number; readonly gOff: number; readonly vth: number; readonly width: number }, vab: number, vc: number): SwitchPoint {
  const raw = (vc - e.vth) / e.width;
  const u = Math.max(-SWITCH_ARG_LIMIT, Math.min(SWITCH_ARG_LIMIT, raw));
  const s = 1 / (1 + Math.exp(-u));
  const g = e.gOff + (e.gOn - e.gOff) * s;
  const ds = Math.abs(raw) < SWITCH_ARG_LIMIT ? (s * (1 - s)) / e.width : 0;
  return { i: g * vab, d: [g, vab * (e.gOn - e.gOff) * ds] };
}
