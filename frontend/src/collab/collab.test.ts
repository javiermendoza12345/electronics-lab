import { createCatalog } from '@elab/catalog';
import { emptyPlcProgram } from '@elab/plc';
import type { Circuit, Project } from '@elab/schema';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { EMPTY_CIRCUIT, addComponent, addWire, pinEnd, type EditContext } from '../stores/circuit/operations';
import { key } from '../stores/circuit/selection';
import { createEditorStore, currentProject, type EditorStore } from '../stores/editor-store';
import { createPlcStore, currentPlcProject, type PlcStore } from '../stores/plc-store';
import { readProject } from './doc';
import { FrameReader, frames } from './peer-link';
import type { EditorPort } from './registry';
import { Binding, parsePresence } from './session';
import { decodeSignal, encodeSignal } from './signal';

const catalog = createCatalog();
let n = 0;
const ctx: EditContext = { resolve: (id) => catalog.get(id), newId: () => `i${++n}` };
const base = (circuit: Circuit = EMPTY_CIRCUIT, extra: Partial<Project> = {}): Project => ({
  id: 'p', name: 'P', kind: 'analog', circuit, simulation: { analysis: 'op' }, createdAt: '2026-12-21T00:00:00.000Z', updatedAt: '2026-12-21T00:00:00.000Z', ...extra,
});

const circuitPort = (store: EditorStore): EditorPort => ({ get: () => currentProject(store.getState()), revision: () => store.getState().revision, subscribe: (l) => store.subscribe(l), applyRemote: (p) => store.getState().applyRemote(p) });
const plcPort = (store: PlcStore): EditorPort => ({ get: () => currentPlcProject(store.getState()), revision: () => store.getState().revision, subscribe: (l) => store.subscribe(l), applyRemote: (p) => store.getState().applyRemote(p) });

/** Dos documentos unidos por una red que se puede cortar para simular cambios simultáneos. */
function network() {
  const a = new Y.Doc();
  const b = new Y.Doc();
  let online = true;
  const queue: (() => void)[] = [];
  const pipe = (from: Y.Doc, to: Y.Doc) =>
    from.on('update', (u: Uint8Array, origin: unknown) => {
      if (origin === 'remoto') return;
      const deliver = () => Y.applyUpdate(to, u, 'remoto');
      if (online) deliver();
      else queue.push(deliver);
    });
  const cut = () => (online = false);
  const heal = () => {
    online = true;
    for (const f of queue.splice(0)) f();
  };
  return { a, b, connect: () => { Y.applyUpdate(b, Y.encodeStateAsUpdate(a), 'remoto'); pipe(a, b); pipe(b, a); }, cut, heal };
}

function pair(project: Project) {
  const net = network();
  const host = createEditorStore(project, ctx);
  new Binding(net.a, circuitPort(host), true);
  net.connect();
  const guest = createEditorStore(readProject(net.b, base(EMPTY_CIRCUIT, { id: 'q' }), ctx.resolve), ctx);
  new Binding(net.b, circuitPort(guest), false);
  return { host, guest, ...net };
}
const circuitOf = (s: EditorStore) => s.getState().history.present;
const byId = (c: Circuit) => JSON.stringify([c.components, c.wires, c.junctions, c.labels].map((l) => [...l].sort((x, y) => (x.id < y.id ? -1 : 1))));

function resistorAndCap() {
  const r = addComponent(EMPTY_CIRCUIT, ctx, 'passive.resistor', { x: 0, y: 0 });
  const c = addComponent(r.circuit, ctx, 'passive.capacitor', { x: 10, y: 0 });
  return { r: r.id, c: c.id, circuit: addWire(c.circuit, ctx, pinEnd(r.id, '2'), pinEnd(c.id, '1')).circuit };
}

describe('edición a la vez de un circuito', () => {
  it('la placa de KiCad llega a la otra persona, y quitarla también', () => {
    const board = { format: 'kicad_pcb', name: 'placa', data: 'abcd', links: [] } as const;
    const { host, guest } = pair(base(EMPTY_CIRCUIT, { board: { ...board, links: [] } }));
    expect(currentProject(guest.getState()).board).toEqual(board);
    guest.getState().setBoard({ ...board, name: 'otra', links: [] });
    expect(currentProject(host.getState()).board?.name).toBe('otra');
    host.getState().setBoard(null);
    expect(currentProject(guest.getState()).board).toBeUndefined();
  });

  it('quien se une recibe el proyecto y los cambios van en los dos sentidos', () => {
    const { host, guest } = pair(base(resistorAndCap().circuit));
    expect(circuitOf(guest)).toEqual(circuitOf(host)); // también en el mismo orden: las redes se numeran igual
    guest.getState().place('power.ground', { x: 0, y: 10 });
    expect(circuitOf(host).components).toHaveLength(3);
    host.getState().renameProject('Nuevo nombre');
    expect(guest.getState().project.name).toBe('Nuevo nombre');
    host.getState().setSimulationConfig({ analysis: 'tran', tran: { step: 1e-5, stop: 1e-2 } });
    expect(guest.getState().project.simulation.analysis).toBe('tran');
  });

  it('deshacer solo deshace lo propio', () => {
    const s = resistorAndCap();
    const { host, guest } = pair(base(s.circuit));
    host.getState().setProperty(s.r, 'resistance', 4700);
    guest.getState().select(new Set([key('c', s.r)]));
    guest.getState().move(5, 0);
    const added = guest.getState().place('power.ground', { x: 0, y: 20 });
    host.getState().undo(); // vuelve el valor de R1, pero no el sitio ni la tierra
    for (const store of [host, guest]) {
      const r = circuitOf(store).components.find((x) => x.id === s.r);
      expect(r?.props['resistance']).not.toBe(4700);
      expect(r?.position.x).toBe(5);
      expect(circuitOf(store).components.some((x) => x.id === added)).toBe(true);
    }
    host.getState().redo();
    expect(circuitOf(guest).components.find((x) => x.id === s.r)?.props['resistance']).toBe(4700);
  });

  it('cambios simultáneos convergen: borrar una pieza mientras el otro la cablea', () => {
    const s = resistorAndCap();
    const { host, guest, cut, heal } = pair(base(s.circuit));
    cut();
    host.getState().select(new Set([key('c', s.c)]));
    host.getState().deleteSelection();
    guest.getState().startWire({ end: pinEnd(s.c, '2') });
    guest.getState().finishWire({ end: pinEnd(s.r, '1') });
    heal();
    expect(byId(circuitOf(host))).toBe(byId(circuitOf(guest)));
    expect(circuitOf(host).wires).toHaveLength(0); // ningún cable suelto
    host.getState().undo(); // la pieza vuelve con los dos cables
    expect(byId(circuitOf(host))).toBe(byId(circuitOf(guest)));
    expect(circuitOf(host).wires).toHaveLength(2);
  });

  it('dos piezas creadas a la vez no comparten referencia', () => {
    const { host, guest, cut, heal } = pair(base());
    cut();
    host.getState().place('passive.resistor', { x: 0, y: 0 });
    guest.getState().place('passive.resistor', { x: 0, y: 8 });
    heal();
    expect(circuitOf(host).components.map((c) => c.ref).sort()).toEqual(['R1', 'R2']);
    expect(byId(circuitOf(host))).toBe(byId(circuitOf(guest)));
  });

  it.each([
    ['board.arduino-uno', 'arduino-cpp', 'sketch.ino'],
    ['board.raspberry-pi-pico', 'micropython', 'main.py'],
  ] as const)('el código de %s se mezcla letra a letra', (typeId, language, file) => {
    const board = addComponent(EMPTY_CIRCUIT, ctx, typeId, { x: 0, y: 0 });
    const unit = (text: string) => ({ id: 'k', boardComponentId: board.id, language, files: { [file]: text } });
    const { host, guest, cut, heal } = pair(base(board.circuit, { code: [unit('int a;\nint b;\n')] }));
    cut();
    host.getState().setCode(unit('int alfa;\nint b;\n'));
    guest.getState().setCode(unit('int a;\nint beta;\n'));
    heal();
    for (const s of [host, guest]) expect(s.getState().project.code?.[0]?.files[file]).toBe('int alfa;\nint beta;\n');
  });

  it('ignora lo que no cumple el formato', () => {
    const { host, b } = pair(base(resistorAndCap().circuit));
    const before = byId(circuitOf(host));
    b.transact(() => {
      b.getMap('components').set('malo', { id: 'malo', typeId: '../x' });
      b.getMap('components').set('otro', { id: 'no-coincide' });
      b.getMap('wires').set('w', 'texto');
      b.getMap('project').set('name', 42);
    }, 'ataque');
    expect(byId(circuitOf(host))).toBe(before);
    expect(host.getState().project.name).toBe('P');
  });

  it('aguanta muchos cambios simultáneos al azar sin divergir', () => {
    let seed = 7;
    const rnd = (k: number) => (seed = (seed * 48271) % 2147483647) % k;
    const { host, guest, cut, heal } = pair(base(resistorAndCap().circuit));
    for (let round = 0; round < 150; round++) {
      cut();
      for (const s of [host, guest]) {
        for (let i = 0; i < 1 + rnd(3); i++) {
          const st = s.getState();
          const comps = circuitOf(s).components;
          const pick = comps[rnd(Math.max(1, comps.length))];
          const other = comps[rnd(Math.max(1, comps.length))];
          const op = rnd(7);
          if (op <= 1 || !pick || !other) st.place('passive.resistor', { x: rnd(40), y: rnd(40) });
          else if (op === 2) { st.select(new Set([key('c', pick.id)])); st.deleteSelection(); }
          else if (op === 3) { st.select(new Set([key('c', pick.id)])); st.move(1 + rnd(3), 0); }
          else if (op === 4) { st.startWire({ end: pinEnd(pick.id, '1') }); st.finishWire({ end: pinEnd(other.id, '2') }); }
          else if (op === 5) st.undo();
          else st.redo();
        }
      }
      heal();
      expect(byId(circuitOf(host))).toBe(byId(circuitOf(guest)));
      const refs = circuitOf(host).components.map((c) => c.ref);
      expect(new Set(refs).size).toBe(refs.length);
    }
  }, 30_000);
});

describe('edición a la vez de un programa de PLC', () => {
  it('sincroniza los campos y mezcla el texto estructurado', () => {
    const net = network();
    const project = base(EMPTY_CIRCUIT, { kind: 'plc', plc: { ...emptyPlcProgram(), st: 'A := 1;\nB := 2;\n' } });
    const host = createPlcStore(project);
    new Binding(net.a, plcPort(host), true);
    net.connect();
    const guest = createPlcStore(readProject(net.b, base(), ctx.resolve));
    new Binding(net.b, plcPort(guest), false);
    expect(guest.getState().project.kind).toBe('plc');
    net.cut();
    host.getState().update((p) => ({ ...p, st: p.st.replace('1', '10'), cycleMs: 50 }));
    guest.getState().update((p) => ({ ...p, st: p.st.replace('2', '20') }));
    net.heal();
    for (const s of [host, guest]) {
      expect(s.getState().plc.st).toBe('A := 10;\nB := 20;\n');
      expect(s.getState().plc.cycleMs).toBe(50);
    }
  });
});

describe('conexión', () => {
  it('parte y une mensajes grandes', () => {
    const data = Uint8Array.from({ length: 50_001 }, (_, i) => i % 251);
    const reader = new FrameReader();
    const out = frames(2, data).map((f) => reader.push(f));
    expect(out.slice(0, -1).every((m) => m === null)).toBe(true);
    expect(out.at(-1)?.type).toBe(2);
    expect(out.at(-1)?.data).toEqual(data);
    expect(reader.push(frames(4, new Uint8Array())[0]!)?.data).toHaveLength(0);
  });

  it('la invitación y la respuesta se distinguen y un código roto se explica', async () => {
    const code = await encodeSignal({ kind: 'invite', sdp: 'v=0', from: 'Ana', project: 'P', room: 'r' });
    expect(await decodeSignal(`https://x.io/#/colaborar/${code.slice(0, 20)}\n ${code.slice(20)}`, 'invite')).toMatchObject({ sdp: 'v=0', from: 'Ana' });
    await expect(decodeSignal(code, 'answer')).rejects.toThrow('tu propia invitación');
    await expect(decodeSignal(code.slice(0, -5), 'invite')).rejects.toThrow('incompleto');
  });

  it('comprueba la posición que llega de la otra persona', () => {
    expect(parsePresence({ cursor: { x: 1, y: 2 }, selected: ['a', 3] })).toEqual({ cursor: { x: 1, y: 2 }, selected: ['a'] });
    expect(parsePresence({ cursor: { x: 'a' } })).toEqual({ cursor: null, selected: [] });
    expect(parsePresence('x')).toBeNull();
  });
});
