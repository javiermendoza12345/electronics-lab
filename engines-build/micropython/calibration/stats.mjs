// Ejecuta los programas en el intérprete del simulador (build-stats) y escribe en JSON cuántas
// veces se cobra cada coste: de medidas/simulador a medidas/stats.json.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const root = new URL('../build-stats/', import.meta.url);
const work = new URL('../medidas/', import.meta.url);
const dir = new URL('simulador/', work);
const { default: factory } = await import(new URL('micropython.mjs', root).href);
const wasm = readFileSync(new URL('micropython.wasm', root));
const COSTS = 256 + 37 + 64 + 2; // ELAB_COSTS
const result = {};
for (const file of readdirSync(dir).filter((f) => f.endsWith('.py')).sort()) {
  let resume = null;
  let text = '';
  const marks = [];
  const m = await factory({
    wasmBinary: wasm,
    elab: {
      suspended: (wake) => (resume = wake),
      stdout: (ptr, len) => (text += new TextDecoder().decode(m.HEAPU8.slice(ptr, ptr + len))),
      paused: () => undefined,
      call: (op) => {
        if (op === 63) marks.push([...new BigInt64Array(m.HEAPU8.buffer, m._elab_stats(), COSTS)].map(Number));
        return 0;
      },
    },
  });
  const str = (s) => {
    const data = new TextEncoder().encode(s);
    const p = m._malloc(data.length + 1);
    m.HEAPU8.set(data, p);
    m.HEAPU8[p + data.length] = 0;
    return p;
  };
  m._elab_init(192 * 1024, str('rp2'), 0, 0, 0);
  const source = readFileSync(new URL(file, dir), 'utf8');
  m._elab_file(str('main.py'), str(source), new TextEncoder().encode(source).length);
  let target = 1e6;
  m._elab_set_target(target);
  m._elab_run();
  while (resume && !text.includes('>>>')) {
    const wake = resume;
    resume = null;
    target += 1e6;
    m._elab_set_target(target);
    wake();
  }
  if (text.includes('Traceback')) throw new Error(`${file}: ${text}`);
  const names = [...text.matchAll(/^@(\S+)/gm)].map((x) => x[1]);
  names.forEach((name, i) => (result[name] = marks[2 * i + 1].map((v, k) => v - marks[2 * i][k])));
}
writeFileSync(new URL('stats.json', work), JSON.stringify(result));
console.log(`${Object.keys(result).length} programas`);
