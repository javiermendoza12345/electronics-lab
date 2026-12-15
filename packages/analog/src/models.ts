import type { DiodeModel } from './ir.js';

/**
 * Modelos de diodo. Solo usan IS, N y RS para que ngspice y el solver MNA resuelvan
 * exactamente la misma ecuación (Shockley con resistencia serie); la capacidad de
 * unión no se modela todavía.
 *
 * 1N4148 y 1N4007: parámetros habituales de los modelos SPICE de fabricante.
 * LEDs: ajustados para la tensión directa típica a 10 mA (rojo ≈ 1,8 V, verde ≈ 2,1 V,
 * amarillo ≈ 2,0 V, azul y blanco ≈ 3,0 V) con N = 2.
 */
export const DIODE_MODELS: Readonly<Record<string, DiodeModel>> = {
  '1N4148': { name: 'D1N4148', is: 2.52e-9, n: 1.752, rs: 0.568 },
  '1N4007': { name: 'D1N4007', is: 7.03e-9, n: 1.81, rs: 0.034 },
};

const N_LED = 2;
/** kT/q a 27 °C (TNOM de ngspice), con las mismas constantes que ngspice. */
const VT = (1.38064852e-23 * 300.15) / 1.6021766208e-19;

/** IS que da la tensión directa `vf` a 10 mA, descontando RS. */
const ledIs = (vf: number, rs: number): number => 0.01 / Math.expm1((vf - 0.01 * rs) / (N_LED * VT));

const led = (name: string, vf: number): DiodeModel => ({ name, is: ledIs(vf, 2), n: N_LED, rs: 2 });

export const LED_MODELS: Readonly<Record<string, DiodeModel>> = {
  rojo: led('LED_ROJO', 1.8),
  verde: led('LED_VERDE', 2.1),
  amarillo: led('LED_AMARILLO', 2.0),
  azul: led('LED_AZUL', 3.0),
  blanco: led('LED_BLANCO', 3.0),
};

export { VT };
