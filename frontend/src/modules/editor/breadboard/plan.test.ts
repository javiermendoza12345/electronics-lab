import { createCatalog } from '@elab/catalog';
import { buildNetlist } from '@elab/netlist';
import type { Circuit, ComponentInstance } from '@elab/schema';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PRACTICE_PROJECTS } from '../../../../../content/practice/index';
import { EMPTY_CIRCUIT, addComponent, addWire, pinEnd } from '../../../stores/circuit/operations';
import { boardModel, holeAt, holeName, railColumns, stripHoles, stripOf } from './board';
import { LOGIC_CHIPS } from './chips';
import { breadboardPlan, checkPlan, isHole, type BreadboardPlan } from './plan';
import { parseProgress, planKey } from './progress';
import { buildSteps, ceramicCode, wireColors } from './steps';

const catalog = createCatalog();
const resolve = (id: string) => catalog.get(id);

type Item = readonly [ref: string, typeId: string, props?: ComponentInstance['props']];

/** Circuito a partir de sus piezas y de los pines que une cada cable («R1.1»). */
function circuit(items: readonly Item[], wires: readonly (readonly [string, string])[]): Circuit {
  let n = 0;
  const ctx = { resolve, newId: () => `id${++n}` };
  let c = EMPTY_CIRCUIT;
  const ids = new Map<string, string>();
  items.forEach(([ref, typeId, props], i) => {
    const r = addComponent(c, ctx, typeId, { x: i * 40, y: 0 });
    c = { ...r.circuit, components: r.circuit.components.map((k) => (k.id === r.id ? { ...k, ref, props: { ...k.props, ...props } } : k)) };
    ids.set(ref, r.id);
  });
  const end = (s: string) => {
    const dot = s.indexOf('.');
    return pinEnd(ids.get(s.slice(0, dot)) ?? '', s.slice(dot + 1));
  };
  for (const [a, b] of wires) c = addWire(c, ctx, end(a), end(b), []).circuit;
  return c;
}

const plans = new Map<Circuit, BreadboardPlan>();
/** Cada circuito se planifica una vez: varias pruebas recorren todas las prácticas. */
const planOf = (c: Circuit, size?: 400 | 830): BreadboardPlan => {
  const known = size === undefined ? plans.get(c) : undefined;
  if (known) return known;
  const plan = breadboardPlan(c, resolve, size);
  if (!plan) throw new Error('no cabe');
  if (size === undefined) plans.set(c, plan);
  return plan;
};
const partOf = (plan: BreadboardPlan, ref: string) => {
  const p = plan.parts.find((k) => k.part.ref === ref);
  if (!p) throw new Error(`falta ${ref}`);
  return p;
};
const holes = (plan: BreadboardPlan, ref: string) => new Map(partOf(plan, ref).legs.map((l) => [l.pin, l.hole] as const));

const LED: Circuit = circuit(
  [['V1', 'power.dc-voltage', { voltage: 5 }], ['R1', 'passive.resistor', { resistance: 330 }], ['D1', 'semiconductor.led'], ['G1', 'power.ground']],
  [['V1.+', 'R1.1'], ['R1.2', 'D1.A'], ['D1.K', 'G1.G'], ['V1.-', 'G1.G']],
);

describe('protoboard real', () => {
  it('400 puntos son 400 agujeros y 830 son 830', () => {
    for (const size of [400, 830] as const) {
      const m = boardModel(size, 1);
      expect(m.columns * 10 + railColumns(m).length * 4).toBe(size);
    }
  });

  it('las filas e y f están a la distancia de un chip y no hay agujeros en el canal', () => {
    const m = boardModel(400, 1);
    expect(holeAt(m, 0, 3, 7)).toMatchObject({ row: 'e' });
    expect(holeAt(m, 0, 3, 10)).toMatchObject({ row: 'f' });
    expect(holeAt(m, 0, 3, 8)).toBeUndefined();
    expect(holeAt(m, 0, 31, 7)).toBeUndefined();
    expect(stripOf({ board: 0, row: 'a', col: 3 })).toBe(stripOf({ board: 0, row: 'e', col: 3 }));
    expect(stripOf({ board: 0, row: 'e', col: 3 })).not.toBe(stripOf({ board: 0, row: 'f', col: 3 }));
    expect(stripHoles(m, '0:B7').map((h) => holeName(h, m))).toEqual(['f7', 'g7', 'h7', 'i7', 'j7']);
  });
});

describe('plan de montaje', () => {
  it.each(PRACTICE_PROJECTS.map((p) => [p.project.name, p.project.circuit] as const))('%s: la placa une lo mismo que el esquema', (_, c) => {
    const plan = planOf(c);
    expect(checkPlan(plan)).toEqual([]);
    // Todo pin conectado de una pieza de verdad está en el montaje, y en su red.
    const netlist = buildNetlist(c, { resolve });
    const mounted = new Map([...plan.parts.flatMap((p) => p.legs.map((l) => [`${p.part.id}.${l.pin}`, l.net] as const)), ...plan.bench.externals.flatMap((x) => x.pins.map((p) => [`${x.id}.${p.id}`, p.net] as const))]);
    const byId = new Map(c.components.map((k) => [k.id, k]));
    for (const net of netlist.nets.filter((k) => k.pins.length > 1)) for (const pin of net.pins) {
      const inst = byId.get(pin.componentId);
      const def = resolve(inst?.typeId ?? '');
      if (!inst || !def || LOGIC_CHIPS[inst.typeId] || /^(power\.ground|board\.breadboard|logic\.(probe|input)|instrument\.(voltmeter|oscilloscope|multimeter))$/.test(inst.typeId)) continue;
      if (def.pins.find((p) => p.id === pin.pinId)?.ground) continue;
      expect(mounted.get(`${inst.id}.${pin.pinId}`), `${inst.ref}.${pin.pinId}`).toBe(net.id);
    }
  });

  it('la comprobación detecta un cable de menos y uno de más', () => {
    const plan = planOf(LED);
    expect(plan.wires.length).toBeGreaterThan(2);
    expect(checkPlan({ ...plan, wires: plan.wires.slice(1) }).join()).toContain('partida');
    const [d, r] = [holes(plan, 'D1'), holes(plan, 'R1')];
    const spare = (h: { board: number; row: string; col: number } | undefined) => ({ hole: stripHoles(plan.board, stripOf(h ?? { board: 0, row: 'a', col: 1 })).find((k) => !plan.wires.some((w) => [w.a, w.b].some((e) => isHole(e) && e.hole.row === k.row && e.hole.col === k.col)) && ![...d.values(), ...r.values()].some((o) => o.row === k.row && o.col === k.col)) ?? { board: 0, row: 'a', col: 30 } });
    const short = { id: 'x', net: 'x', kind: 'signal' as const, a: spare(r.get('1')), b: spare(d.get('K')) };
    expect(checkPlan({ ...plan, wires: [...plan.wires, short] }).join()).toContain('corto');
  });

  it('un 555 va a caballo del canal con la patilla 1 abajo a la izquierda', () => {
    const c = circuit([['U1', 'semiconductor.timer-555'], ['V1', 'power.dc-voltage'], ['G1', 'power.ground']], [['U1.VCC', 'V1.+'], ['U1.GND', 'G1.G'], ['V1.-', 'G1.G']]);
    const u = holes(planOf(c), 'U1');
    const col = u.get('GND')?.col ?? 0;
    expect(['GND', 'TRIG', 'OUT', 'RST', 'CTRL', 'THR', 'DIS', 'VCC'].map((p) => `${u.get(p)?.row}${(u.get(p)?.col ?? 0) - col}`)).toEqual(['f0', 'f1', 'f2', 'f3', 'e3', 'e2', 'e1', 'e0']);
  });

  it('el transistor respeta el orden E, B, C de su cara plana', () => {
    const c = circuit([['Q1', 'semiconductor.npn'], ['R1', 'passive.resistor'], ['R2', 'passive.resistor']], [['Q1.B', 'R1.1'], ['Q1.C', 'R2.1']]);
    const plan = planOf(c);
    const q = holes(plan, 'Q1');
    const order = [...q.entries()].sort((a, b) => a[1].col - b[1].col).map(([pin]) => pin).join('');
    expect(order).toBe((partOf(plan, 'Q1').body.mark?.y ?? 0) > 0 ? 'EBC' : 'CBE');
  });

  it('el pulsador queda a caballo y cada pareja unida es de la misma columna', () => {
    const c = circuit([['S1', 'electromechanical.pushbutton'], ['R1', 'passive.resistor'], ['V1', 'power.dc-voltage'], ['G1', 'power.ground']], [['V1.+', 'S1.1'], ['S1.2', 'R1.1'], ['R1.2', 'G1.G'], ['V1.-', 'G1.G']]);
    const plan = planOf(c);
    const legs = partOf(plan, 'S1').legs;
    expect(legs.map((l) => l.hole.row).sort()).toEqual(['e', 'e', 'f', 'f']);
    expect(new Set(legs.filter((l) => l.pin === '1').map((l) => l.hole.col)).size).toBe(1);
    expect(checkPlan(plan)).toEqual([]);
  });

  it('las compuertas se reparten en chips reales con su alimentación', () => {
    const gates: Item[] = Array.from({ length: 5 }, (_, i) => [`U${i + 1}`, 'logic.and']);
    const c = circuit([...gates, ['A', 'logic.input', { value: '1' }]], [...gates.map(([ref]) => ['A.Y', `${ref}.A`] as const)]);
    const plan = planOf(c);
    const chips = plan.parts.filter((p) => p.part.kind === 'chip');
    expect(chips.map((p) => [p.part.name, p.part.value])).toEqual([['74HC08', 'U1, U2, U3, U4'], ['74HC08', 'U5']]);
    expect(plan.bench.externals.map((x) => x.value)).toEqual(['5 V']);
    // Las entradas B, sin conectar, van a tierra: una entrada CMOS no se deja al aire.
    expect(chips[0]?.legs.find((l) => l.pin === 'U1.B')?.net).toBe(plan.bench.ground);
    expect(chips[1]?.part.chip?.idle).toEqual([4, 5, 9, 10, 12, 13]);
    expect(plan.wires.filter((w) => w.level).map((w) => w.level)).toEqual([{ ref: 'A', high: true }]);
    expect(checkPlan(plan)).toEqual([]);
  });

  it('cada chip lógico usa cada patilla una sola vez', () => {
    for (const [type, chip] of Object.entries(LOGIC_CHIPS)) {
      const used = [chip.vcc, chip.gnd, ...chip.units.flatMap((u) => Object.values(u).flat()), ...(chip.tied ?? []).flat()];
      expect(new Set(used).size, type).toBe(used.length);
      expect(Math.max(...used), type).toBeLessThanOrEqual(chip.pins);
      const inputs = resolve(type)?.pins.map((p) => p.id).filter((id) => id !== 'CO').sort();
      for (const u of chip.units) expect(Object.keys(u).sort(), type).toEqual(inputs);
    }
  });

  it('un circuito grande pasa a una placa mayor o a varias', () => {
    const items: Item[] = Array.from({ length: 24 }, (_, i) => [`U${i + 1}`, 'semiconductor.timer-555']);
    const c = circuit(items, items.slice(1).map(([ref], i) => [`U${i + 1}.OUT`, `${ref}.TRIG`] as const));
    const small = planOf(c, 400);
    expect(small.board.count).toBeGreaterThan(1);
    expect(checkPlan(small)).toEqual([]);
    const auto = planOf(c);
    expect(auto.board.size).toBe(830);
    expect(checkPlan(auto)).toEqual([]);
    const huge: Item[] = Array.from({ length: 120 }, (_, i) => [`U${i + 1}`, 'semiconductor.timer-555']);
    expect(breadboardPlan(circuit(huge, []), resolve)).toBeNull();
  });

  it('la batería y el panel solar alimentan los raíles y se conectan al final', () => {
    for (const source of ['power.battery', 'power.solar-panel']) {
      const c = circuit([['B1', source], ['R1', 'passive.resistor'], ['G1', 'power.ground']], [['B1.+', 'R1.1'], ['R1.2', 'G1.G'], ['B1.-', 'G1.G']]);
      const { bench } = planOf(c);
      expect(bench.externals.map((x) => x.role)).toEqual(['supply']);
      expect(bench.plus).toEqual([bench.externals[0]?.pins.find((p) => p.id === '+')?.net]);
    }
    const series = circuit([['B1', 'power.battery', { cells: 6 }], ['R1', 'passive.resistor']], [['B1.+', 'R1.1'], ['B1.-', 'R1.2']]);
    expect(planOf(series).bench.warnings[0]).toContain('Peligro');
  });

  it('un optoacoplador va a caballo del canal y un triac, en línea', () => {
    const c = circuit(
      [['U1', 'semiconductor.optocoupler'], ['Q1', 'semiconductor.triac'], ['R1', 'passive.resistor'], ['R2', 'passive.resistor'], ['R3', 'passive.resistor']],
      [['U1.A', 'R1.1'], ['U1.K', 'R1.2'], ['U1.C', 'R2.1'], ['U1.E', 'Q1.G'], ['Q1.MT1', 'R3.1'], ['Q1.MT2', 'R2.2']],
    );
    const plan = planOf(c);
    expect(checkPlan(plan)).toEqual([]);
    const rows = (ref: string) => new Set([...holes(plan, ref).values()].map((h) => h.row)).size;
    expect([rows('U1'), rows('Q1')]).toEqual([2, 1]);
  });

  it('avisa si una parte lleva tensión peligrosa', () => {
    const c = circuit([['V1', 'power.ac-voltage', { amplitude: 325 }], ['R1', 'passive.resistor']], [['V1.+', 'R1.1'], ['V1.-', 'R1.2']]);
    expect(planOf(c).bench.warnings[0]).toContain('325 V');
    expect(planOf(LED).bench.warnings).toEqual([]);
  });
});

describe('pasos', () => {
  it('cada pieza y cada cable tienen su paso, y la alimentación va al final', () => {
    for (const { project } of PRACTICE_PROJECTS) {
      const plan = planOf(project.circuit);
      const steps = buildSteps(plan);
      expect(steps.flatMap((s) => (s.part ? [s.part] : [])).sort()).toEqual(plan.parts.map((p) => p.part.id).sort());
      expect(steps.flatMap((s) => (s.wire ? [s.wire] : [])).sort()).toEqual(plan.wires.map((w) => w.id).sort());
      const check = steps.findIndex((s) => s.id === 'check');
      const supply = new Set(plan.bench.externals.filter((x) => x.role === 'supply').map((x) => x.id));
      steps.forEach((s, i) => {
        const w = plan.wires.find((k) => k.id === s.wire);
        if (w) expect([w.a, w.b].some((e) => !isHole(e) && supply.has(e.external))).toBe(i > check);
      });
    }
  });

  it('dice la polaridad y las bandas', () => {
    const plan = planOf(LED);
    const steps = buildSteps(plan);
    const led = steps.find((s) => s.title.startsWith('D1'));
    const a = holes(plan, 'D1').get('A');
    expect(led?.text).toContain(`La patilla larga (+) en ${a?.row}${a?.col}`);
    const r = steps.find((s) => s.title.startsWith('R1'));
    expect(r?.bands).toHaveLength(4);
    expect(r?.tips.join()).toContain('naranja, naranja');
    const colors = wireColors(plan);
    for (const w of plan.wires.filter((k) => k.kind === 'ground')) expect(colors.get(w.id)?.name).toBe('Cable negro');
  });

  it('el código de los cerámicos', () => {
    expect([100e-9, 10e-9, 22e-12, 4.7e-12, 1e-6, 470e-12].map(ceramicCode)).toEqual(['104', '103', '220', '4.7', '105', '471']);
    expect(ceramicCode(0)).toBeNull();
  });

  it('el 74HC595 y el DS18B20 se pinchan; los módulos (L298N, RFID, teclado…) quedan fuera, con cables', () => {
    const demo = (name: string): Circuit => {
      const text = readFileSync(new URL(`../../../../../e2e/fixtures/${name}.elab.json`, import.meta.url), 'utf8');
      return (JSON.parse(text) as { project: { circuit: Circuit } }).project.circuit;
    };
    const station = planOf(demo('estacion-encoder-74hc595'));
    expect(checkPlan(station)).toEqual([]);
    expect(partOf(station, 'U2').part.kind).toBe('chip');
    expect(partOf(station, 'U3').part.kind).toBe('transistor');
    const door = planOf(demo('puerta-rfid-teclado-l298n'));
    expect(checkPlan(door)).toEqual([]);
    expect(door.parts).toEqual([]);
  });

  it('el avance se descarta si está dañado y su clave cambia con el circuito', () => {
    expect(parseProgress('{"a":{"plan":"x","step":3},"b":{"plan":1,"step":2},"c":null}')).toEqual({ a: { plan: 'x', step: 3 } });
    expect(parseProgress('no es json')).toEqual({});
    const other = { ...LED, components: LED.components.map((c) => (c.ref === 'R1' ? { ...c, props: { resistance: 1000 } } : c)) };
    expect(planKey(buildSteps(planOf(LED)))).toBe(planKey(buildSteps(planOf(LED))));
    expect(planKey(buildSteps(planOf(other)))).not.toBe(planKey(buildSteps(planOf(LED))));
  });
});
