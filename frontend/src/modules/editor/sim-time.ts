/** Velocidades que ofrece la barra de estado (1 = tiempo real). */
export const RATES: readonly number[] = [0.001, 0.01, 0.1, 0.25, 0.5, 1, 2, 5];

/** Duraciones de un paso en pausa, en segundos. */
export const STEP_SIZES: readonly number[] = [0.0001, 0.001, 0.01, 0.1];

/** Tiempo simulado con la precisión que hace falta para ver pasos de 0,1 ms. */
export function formatSimTime(seconds: number): string {
  if (seconds < 1) return `${(seconds * 1000).toFixed(1)} ms`;
  return `${seconds.toFixed(seconds < 10 ? 4 : 3)} s`;
}

/** Velocidad como factor: «1×», «0,1×», «0,001×». */
export function formatRate(rate: number): string {
  return `${String(Number(rate.toPrecision(rate >= 1 ? 3 : 2))).replace('.', ',')}×`;
}

/** Duración de un paso para el selector: «0,1 ms», «10 ms». */
export function formatStep(seconds: number): string {
  const ms = seconds * 1000;
  return `${ms < 1 ? ms.toFixed(1).replace('.', ',') : ms.toFixed(0)} ms`;
}
