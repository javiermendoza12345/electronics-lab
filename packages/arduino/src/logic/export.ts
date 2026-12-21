import { transitions, levelAt, type Channel } from './trace.js';

/** Todos los flancos de varios canales, en orden, con el índice de su canal. */
function merged(channels: readonly (readonly [string, Channel])[]): { readonly time: number; readonly index: number; readonly high: boolean }[] {
  return channels.flatMap(([, c], index) => [...transitions(c)].map((e) => ({ ...e, index }))).sort((a, b) => a.time - b.time);
}

const initial = (c: Channel): number => levelAt(c, c.times[0] ?? 0) ?? 0;

/** Tabla con una fila por cambio: el instante y el nivel de cada canal. */
export function logicCsv(channels: readonly (readonly [string, Channel])[]): string {
  const levels = channels.map(([, c]) => initial(c));
  const start = Math.min(...channels.map(([, c]) => c.times[0] ?? 0));
  const rows = [`tiempo_s,${channels.map(([name]) => name).join(',')}`, `${start.toFixed(9)},${levels.join(',')}`];
  for (const e of merged(channels)) {
    levels[e.index] = e.high ? 1 : 0;
    rows.push(`${e.time.toFixed(9)},${levels.join(',')}`);
  }
  return `${rows.join('\n')}\n`;
}

/** Value Change Dump (IEEE 1364): lo abren GTKWave, PulseView y otros visores. */
export function logicVcd(channels: readonly (readonly [string, Channel])[]): string {
  const id = (i: number): string => String.fromCodePoint(33 + i);
  const lines = [
    '$comment Electronics Lab $end',
    '$timescale 1 ns $end',
    '$scope module placa $end',
    ...channels.map(([name], i) => `$var wire 1 ${id(i)} ${name} $end`),
    '$upscope $end',
    '$enddefinitions $end',
    '#0',
    '$dumpvars',
    ...channels.map(([, c], i) => `${initial(c)}${id(i)}`),
    '$end',
  ];
  let now = 0;
  for (const e of merged(channels)) {
    const t = Math.round(e.time * 1e9);
    if (t > now) {
      lines.push(`#${t}`);
      now = t;
    }
    lines.push(`${e.high ? 1 : 0}${id(e.index)}`);
  }
  return `${lines.join('\n')}\n`;
}
