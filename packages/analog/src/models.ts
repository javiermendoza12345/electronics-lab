import type { BjtModel, DiodeModel, Indicator, MosModel, SensorModel } from './ir.js';

/**
 * Modelos de diodo. Solo usan IS, N y RS para que ngspice y el solver MNA resuelvan
 * exactamente la misma ecuación (Shockley con resistencia serie); la capacidad de unión
 * solo se añade en ngspice a los diodos de un transformador (WINDING_DIODE_CAPACITANCE).
 *
 * 1N4148 y 1N4007: parámetros habituales de los modelos SPICE de fabricante.
 * 1N34A: diodo de germanio de punta de contacto (detector de las radios de galena),
 * ajustado para unos 0,3 V a 1 mA y 0,13 V a 10 µA.
 * LEDs: ajustados para la tensión directa típica a 10 mA (rojo ≈ 1,8 V, verde ≈ 2,1 V,
 * amarillo ≈ 2,0 V, azul y blanco ≈ 3,0 V) con N = 2.
 */
export const DIODE_MODELS: Readonly<Record<string, DiodeModel>> = {
  '1N4148': { name: 'D1N4148', is: 2.52e-9, n: 1.752, rs: 0.568 },
  '1N4007': { name: 'D1N4007', is: 7.03e-9, n: 1.81, rs: 0.034 },
  '1N34A': { name: 'D1N34A', is: 2e-7, n: 1.3, rs: 7, gap: 0.67 },
};

const N_LED = 2;
/** kT/q a 27 °C (TNOM de ngspice), con las mismas constantes que ngspice. */
const VT = (1.38064852e-23 * 300.15) / 1.6021766208e-19;

/** IS que da la tensión directa `vf` a 10 mA, descontando RS. */
const ledIs = (vf: number, rs: number): number => 0.01 / Math.expm1((vf - 0.01 * rs) / (N_LED * VT));

/** El ancho de banda efectivo da unos −2 mV/°C, lo que indican las hojas de datos. */
const led = (name: string, vf: number): DiodeModel => ({ name, is: ledIs(vf, 2), n: N_LED, rs: 2, gap: vf + 0.5 });

export const LED_MODELS: Readonly<Record<string, DiodeModel>> = {
  rojo: led('LED_ROJO', 1.8),
  verde: led('LED_VERDE', 2.1),
  amarillo: led('LED_AMARILLO', 2.0),
  azul: led('LED_AZUL', 3.0),
  blanco: led('LED_BLANCO', 3.0),
};

export { VT };

/** GMIN que ngspice pone en paralelo con cada unión (igual que el solver MNA). */
const JUNCTION_GMIN = 1e-12;

/**
 * Corriente de un diodo dada la tensión entre sus terminales (ánodo menos cátodo),
 * resolviendo la resistencia serie: v = vd + RS·I(vd), con I(vd) = IS·(e^(vd/NVt) − 1) + GMIN·vd.
 * Así se obtiene la corriente de un LED a partir de las tensiones de red de cualquiera de
 * los dos motores.
 */
export function diodeCurrent(model: DiodeModel, v: number): number {
  const nvt = model.n * VT;
  const id = (vd: number): number => model.is * Math.expm1(Math.min(vd / nvt, 700)) + JUNCTION_GMIN * vd;
  if (model.rs === 0) return id(v);
  // f(vd) = vd + RS·I(vd) − v es monótona creciente: Newton con salvaguarda de bisección.
  let lo = Math.min(0, v);
  let hi = Math.max(0, v);
  let vd = Math.min(v, hi);
  for (let i = 0; i < 100; i++) {
    const f = vd + model.rs * id(vd) - v;
    if (Math.abs(f) < 1e-12) break;
    if (f > 0) hi = vd;
    else lo = vd;
    const df = 1 + model.rs * ((model.is * Math.exp(Math.min(vd / nvt, 700))) / nvt + JUNCTION_GMIN);
    let next = vd - f / df;
    if (!(next > lo && next < hi)) next = (lo + hi) / 2;
    if (Math.abs(next - vd) < 1e-15) break;
    vd = next;
  }
  return id(vd);
}

/**
 * Transistores bipolares: IS, BF y BR de los modelos SPICE de fabricante más difundidos
 * (sin resistencias internas, capacidades ni efecto Early). El TIP31C, de potencia, está
 * aproximado con su hoja de datos: VBE ≈ 0,72 V y una ganancia de unas 80 veces a 1 A.
 */
export const BJT_MODELS: Readonly<Record<string, BjtModel>> = {
  '2N2222': { name: 'Q2N2222', polarity: 'npn', is: 14.34e-15, bf: 255.9, br: 6.092 },
  '2N3904': { name: 'Q2N3904', polarity: 'npn', is: 6.734e-15, bf: 416.4, br: 0.7371 },
  TIP31C: { name: 'QTIP31C', polarity: 'npn', is: 1e-12, bf: 80, br: 4 },
  '2N3906': { name: 'Q2N3906', polarity: 'pnp', is: 1.41e-15, bf: 180.7, br: 4.977 },
};

/**
 * MOSFET de acumulación, aproximados con el nivel 1 a partir de la hoja de datos:
 * 2N7000: VGS(th) ≈ 2,1 V y RDS(on) ≈ 1,7 Ω con VGS = 5 V.
 * IRLZ44N (potencia, nivel lógico): VGS(th) ≈ 1,5 V y RDS(on) ≈ 25 mΩ con VGS = 5 V.
 * BS250 (canal P): VGS(th) ≈ −2,5 V y RDS(on) ≈ 5 Ω con VGS = −10 V.
 */
export const MOS_MODELS: Readonly<Record<string, MosModel>> = {
  '2N7000': { name: 'M2N7000', polarity: 'nmos', vto: 2.1, kp: 0.2, lambda: 0.01, is: 1e-14 },
  IRLZ44N: { name: 'MIRLZ44N', polarity: 'nmos', vto: 1.5, kp: 11.4, lambda: 0.01, is: 1e-14 },
  BS250: { name: 'MBS250', polarity: 'pmos', vto: -2.5, kp: 0.027, lambda: 0.01, is: 1e-14 },
};

/** Cero absoluto en °C. */
const KELVIN = 273.15;

/** Resistencia de un sensor resistivo para el valor de su magnitud (lx o °C). */
export function sensorResistance(model: SensorModel, value: number): number {
  if (model.kind === 'ldr') return model.r10 * Math.pow(Math.max(value, 1e-3) / 10, -model.gamma);
  if (model.kind === 'ntc') return model.r25 * Math.exp(model.beta * (1 / (value + KELVIN) - 1 / (25 + KELVIN)));
  return Number.NaN;
}

/**
 * Estado de un actuador a partir de la tensión entre sus redes: rpm de un motor
 * (ω = f.c.e.m. / Ke), la tensión de un zumbador, la parte de su potencia que recibe una
 * lámpara o si un contactor está cerrado.
 */
export function indicatorValue(ind: Indicator, volts: number): number {
  if (ind.kind === 'motor') return ((volts / ind.ke) * 60) / (2 * Math.PI);
  if (ind.kind === 'relay') return volts / ind.ohms;
  if (ind.kind === 'load') return (volts / ind.volts) ** 2;
  if (ind.kind === 'motor3') return ind.rpm * Math.min(1, Math.max(-1, volts));
  return volts;
}

/** Consumo de un NEMA 17 activado con su A4988: unos 0,4 A de VMOT a 12 V. */
export const A4988_MOTOR_OHMS = 30;

/** Resistencia de cada transistor de salida del L298N, saturado (además de su caída fija). */
export const L298_ON_OHMS = 0.6;
