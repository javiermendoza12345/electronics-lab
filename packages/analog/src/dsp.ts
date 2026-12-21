/**
 * Tratamiento de señales de un transitorio: remuestreo uniforme, medidas (media, RMS,
 * frecuencia), disparo de osciloscopio, espectro (FFT) y lectura de un diagrama de Bode.
 *
 * Los transitorios de ngspice tienen paso variable, así que todo trabaja con pares
 * (tiempo, valor) y considera la señal lineal entre muestras.
 */

/** Primer índice con t[i] >= value (búsqueda binaria; t es creciente). */
export function lowerBound(t: ArrayLike<number>, value: number): number {
  let lo = 0;
  let hi = t.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((t[mid] ?? 0) < value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Valor interpolado linealmente en el instante `at` (se satura en los extremos). */
export function interpolate(t: ArrayLike<number>, y: ArrayLike<number>, at: number): number {
  const n = Math.min(t.length, y.length);
  if (n === 0) return Number.NaN;
  if (at <= (t[0] ?? 0)) return y[0] ?? Number.NaN;
  if (at >= (t[n - 1] ?? 0)) return y[n - 1] ?? Number.NaN;
  const i = lowerBound(t, at);
  const t0 = t[i - 1] ?? 0;
  const t1 = t[i] ?? 0;
  const y0 = y[i - 1] ?? 0;
  const y1 = y[i] ?? 0;
  return t1 > t0 ? y0 + ((y1 - y0) * (at - t0)) / (t1 - t0) : y1;
}

/**
 * Remuestrea en `n` muestras uniformes entre t0 y t1. Cada muestra es la media de la señal
 * en su intervalo (no un valor puntual), que actúa de filtro antialiasing: una portadora de
 * 1 MHz remuestreada a 48 kHz se promedia en vez de dar un tono falso.
 */
export function resampleUniform(t: ArrayLike<number>, y: ArrayLike<number>, t0: number, t1: number, n: number): Float64Array {
  const out = new Float64Array(n);
  const len = Math.min(t.length, y.length);
  if (len === 0 || !(t1 > t0) || n <= 0) return out;
  const dt = (t1 - t0) / n;
  // Si hay menos de 2 muestras originales por intervalo, basta con interpolar en el centro.
  const dense = lowerBound(t, t1) - lowerBound(t, t0) > 2 * n;
  if (!dense) {
    for (let k = 0; k < n; k++) out[k] = interpolate(t, y, t0 + (k + 0.5) * dt);
    return out;
  }
  // Integral exacta de la señal lineal a trozos, recorrida una sola vez.
  let i = Math.max(1, lowerBound(t, t0));
  let prevT = t0;
  let prevY = interpolate(t, y, t0);
  for (let k = 0; k < n; k++) {
    const end = t0 + (k + 1) * dt;
    let area = 0;
    while (i < len && (t[i] ?? 0) <= end) {
      const ti = t[i] ?? 0;
      const yi = y[i] ?? 0;
      if (ti > prevT) area += ((yi + prevY) / 2) * (ti - prevT);
      prevT = ti;
      prevY = yi;
      i++;
    }
    const yEnd = interpolate(t, y, end);
    if (end > prevT) area += ((yEnd + prevY) / 2) * (end - prevT);
    prevT = end;
    prevY = yEnd;
    out[k] = area / dt;
  }
  return out;
}

/** Medidas de una señal en un intervalo de tiempo. */
export interface Measurements {
  readonly min: number;
  readonly max: number;
  readonly peakToPeak: number;
  /** Valor medio (lo que marca un multímetro en continua). */
  readonly mean: number;
  /** Valor eficaz total. */
  readonly rms: number;
  /** Valor eficaz de la componente alterna (lo que marca un multímetro en alterna). */
  readonly acRms: number;
  /** Frecuencia por los cruces del valor medio; NaN si no hay al menos dos periodos. */
  readonly frequency: number;
}

/** Medidas de la señal entre `from` y `to` (por defecto, todo el transitorio). */
export function measure(t: ArrayLike<number>, y: ArrayLike<number>, from = Number.NEGATIVE_INFINITY, to = Number.POSITIVE_INFINITY): Measurements {
  const n = Math.min(t.length, y.length);
  const a = Math.max(0, lowerBound(t, from));
  let b = lowerBound(t, to);
  if (b >= n) b = n - 1;
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  let area = 0;
  let area2 = 0;
  for (let i = a; i <= b; i++) {
    const v = y[i] ?? Number.NaN;
    if (!Number.isFinite(v)) continue;
    if (v < min) min = v;
    if (v > max) max = v;
    if (i > a) {
      const dt = (t[i] ?? 0) - (t[i - 1] ?? 0);
      const p = y[i - 1] ?? 0;
      area += ((v + p) / 2) * dt;
      // Integral exacta de un tramo lineal al cuadrado.
      area2 += ((p * p + p * v + v * v) / 3) * dt;
    }
  }
  const span = (t[b] ?? 0) - (t[a] ?? 0);
  if (!(span > 0)) {
    const v = y[a] ?? Number.NaN;
    return { min: v, max: v, peakToPeak: 0, mean: v, rms: Math.abs(v), acRms: 0, frequency: Number.NaN };
  }
  const mean = area / span;
  const rms = Math.sqrt(Math.max(0, area2 / span));
  const acRms = Math.sqrt(Math.max(0, area2 / span - mean * mean));
  return { min, max, peakToPeak: max - min, mean, rms, acRms, frequency: frequencyOf(t, y, a, b, mean, max - min) };
}

/** Frecuencia por los cruces ascendentes del valor medio, con histéresis del 10 % del pico a pico. */
function frequencyOf(t: ArrayLike<number>, y: ArrayLike<number>, a: number, b: number, level: number, pp: number): number {
  if (!(pp > 0)) return Number.NaN;
  const hyst = pp * 0.1;
  let armed = false;
  let first = Number.NaN;
  let last = Number.NaN;
  let count = 0;
  for (let i = a + 1; i <= b; i++) {
    const v = y[i] ?? 0;
    if (v < level - hyst) armed = true;
    const p = y[i - 1] ?? 0;
    if (armed && p < level && v >= level) {
      const t0 = t[i - 1] ?? 0;
      const t1 = t[i] ?? 0;
      const tc = v !== p ? t0 + ((level - p) * (t1 - t0)) / (v - p) : t1;
      if (count === 0) first = tc;
      last = tc;
      count++;
      armed = false;
    }
  }
  return count >= 2 ? (count - 1) / (last - first) : Number.NaN;
}

export type TriggerEdge = 'rising' | 'falling';

/**
 * Instantes (interpolados) en que la señal cruza `level` en el flanco pedido, entre
 * `from` y `to`. Se exige que la señal se aleje del nivel en `hysteresis` antes de volver
 * a disparar, para que el ruido o los rizados no den disparos falsos.
 */
export function triggerTimes(t: ArrayLike<number>, y: ArrayLike<number>, level: number, edge: TriggerEdge, hysteresis = 0, from = Number.NEGATIVE_INFINITY, to = Number.POSITIVE_INFINITY): number[] {
  const out: number[] = [];
  const n = Math.min(t.length, y.length);
  const sign = edge === 'rising' ? 1 : -1;
  let armed = false;
  for (let i = Math.max(1, lowerBound(t, from)); i < n; i++) {
    const t1 = t[i] ?? 0;
    if (t1 > to) break;
    const p = (y[i - 1] ?? 0) * sign;
    const v = (y[i] ?? 0) * sign;
    const l = level * sign;
    if (v < l - hysteresis || (hysteresis === 0 && p < l)) armed = true;
    if (armed && p < l && v >= l) {
      const t0 = t[i - 1] ?? 0;
      out.push(v !== p ? t0 + ((l - p) * (t1 - t0)) / (v - p) : t1);
      armed = false;
    }
  }
  return out;
}

/** FFT radix 2 en el sitio. La longitud debe ser potencia de 2. */
export function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j] ?? 0, re[i] ?? 0];
      [im[i], im[j]] = [im[j] ?? 0, im[i] ?? 0];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const xr = (re[b] ?? 0) * cr - (im[b] ?? 0) * ci;
        const xi = (re[b] ?? 0) * ci + (im[b] ?? 0) * cr;
        re[b] = (re[a] ?? 0) - xr;
        im[b] = (im[a] ?? 0) - xi;
        re[a] = (re[a] ?? 0) + xr;
        im[a] = (im[a] ?? 0) + xi;
        const next = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = next;
      }
    }
  }
}

export interface Spectrum {
  /** Frecuencia de cada línea (Hz), desde 0 hasta la mitad de la frecuencia de muestreo. */
  readonly frequency: Float64Array;
  /** Amplitud de pico de cada línea (V o A), corregida por la ventana de Hann. */
  readonly amplitude: Float64Array;
  /** Separación entre líneas (Hz). */
  readonly resolution: number;
  /** Línea de mayor amplitud sin contar la continua. */
  readonly fundamental: { readonly frequency: number; readonly amplitude: number };
  /** Distorsión armónica total (armónicos 2 a 10 frente a la fundamental), de 0 a 1. */
  readonly thd: number;
  /** Componente continua. */
  readonly dc: number;
}

export const MAX_FFT_POINTS = 65_536;

const nextPow2 = (n: number): number => 2 ** Math.ceil(Math.log2(Math.max(2, n)));

/**
 * Espectro de amplitud de la señal entre `from` y `to` con ventana de Hann. Se usan
 * tantas muestras como tenga el transitorio en ese intervalo (redondeado a potencia de 2,
 * entre 1024 y {@link MAX_FFT_POINTS}).
 */
export function spectrum(t: ArrayLike<number>, y: ArrayLike<number>, from: number, to: number): Spectrum {
  const span = to - from;
  const raw = lowerBound(t, to) - lowerBound(t, from);
  const n = Math.min(MAX_FFT_POINTS, Math.max(1024, nextPow2(raw)));
  const samples = resampleUniform(t, y, from, to, n);
  let dc = 0;
  for (const v of samples) dc += v;
  dc /= n;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  let wsum = 0;
  for (let i = 0; i < n; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
    wsum += w;
    re[i] = ((samples[i] ?? 0) - dc) * w;
  }
  fft(re, im);
  const half = n / 2;
  const frequency = new Float64Array(half);
  const amplitude = new Float64Array(half);
  for (let k = 0; k < half; k++) {
    frequency[k] = k / span;
    amplitude[k] = ((k === 0 ? 1 : 2) * Math.hypot(re[k] ?? 0, im[k] ?? 0)) / wsum;
  }
  amplitude[0] = Math.abs(dc);
  // Fundamental: el mayor pico a partir de la tercera línea (la ventana ensancha la continua).
  let best = 2;
  for (let k = 3; k < half; k++) if ((amplitude[k] ?? 0) > (amplitude[best] ?? 0)) best = k;
  const peakAt = (k: number): number => {
    let m = 0;
    for (let j = Math.max(1, k - 1); j <= Math.min(half - 1, k + 1); j++) m = Math.max(m, amplitude[j] ?? 0);
    return m;
  };
  const fundamental = { frequency: frequency[best] ?? 0, amplitude: peakAt(best) };
  let harm = 0;
  for (let h = 2; h <= 10 && h * best < half; h++) harm += peakAt(h * best) ** 2;
  const thd = fundamental.amplitude > 0 ? Math.sqrt(harm) / fundamental.amplitude : Number.NaN;
  return { frequency, amplitude, resolution: 1 / span, fundamental, thd, dc };
}

/** Lectura de un diagrama de Bode: ganancia máxima y frecuencias de corte a −3 dB. */
export interface BodeMetrics {
  readonly peakDb: number;
  readonly peakFrequency: number;
  /** Corte inferior (la ganancia sube por encima de pico − 3 dB); NaN si no lo hay en el barrido. */
  readonly lowCutoff: number;
  /** Corte superior (la ganancia cae por debajo de pico − 3 dB); NaN si no lo hay. */
  readonly highCutoff: number;
  /** Fase en el corte superior (o en el inferior si no hay superior), en grados. */
  readonly phaseAtCutoff: number;
}

export function bodeMetrics(f: ArrayLike<number>, db: ArrayLike<number>, phase: ArrayLike<number>): BodeMetrics {
  const n = Math.min(f.length, db.length);
  let peak = 0;
  for (let i = 1; i < n; i++) if ((db[i] ?? -Infinity) > (db[peak] ?? -Infinity)) peak = i;
  const peakDb = db[peak] ?? Number.NaN;
  const target = peakDb - 3;
  // Cruce interpolado en escala logarítmica de frecuencia.
  const cross = (i: number, j: number): number => {
    const a = db[i] ?? 0;
    const b = db[j] ?? 0;
    const u = b !== a ? (target - a) / (b - a) : 0;
    return 10 ** (Math.log10(f[i] ?? 1) + u * (Math.log10(f[j] ?? 1) - Math.log10(f[i] ?? 1)));
  };
  let high = Number.NaN;
  let highIndex = -1;
  for (let i = peak + 1; i < n; i++) {
    if ((db[i] ?? 0) < target) {
      high = cross(i - 1, i);
      highIndex = i;
      break;
    }
  }
  let low = Number.NaN;
  let lowIndex = -1;
  for (let i = peak - 1; i >= 0; i--) {
    if ((db[i] ?? 0) < target) {
      low = cross(i, i + 1);
      lowIndex = i;
      break;
    }
  }
  const at = highIndex >= 0 ? highIndex : lowIndex;
  const phaseAtCutoff = at >= 0 ? interpolate(f, phase, at === highIndex ? high : low) : Number.NaN;
  return { peakDb, peakFrequency: f[peak] ?? Number.NaN, lowCutoff: low, highCutoff: high, phaseAtCutoff };
}
