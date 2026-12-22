import { buildNetlist } from '@elab/netlist';
import { describe, expect, it } from 'vitest';
import { editContext, resolveType } from '../../app/catalog';
import { pinEnd } from '../../stores/circuit/operations';
import { key } from '../../stores/circuit/selection';
import { createEditorStore, type EditorStore } from '../../stores/editor-store';
import { GROUND_ID, LED_SLOT, LED_TYPE, RESISTOR_ID, autoAdvance, settleLed, shownStep, solveStep, tourFacts } from './progress';
import { tourProject } from './start';

const newStore = () => createEditorStore(tourProject(), editContext);
const factsOf = (store: EditorStore) => {
  const circuit = store.getState().history.present;
  return tourFacts(circuit, buildNetlist(circuit, { resolve: resolveType }));
};
const wire = (store: EditorStore, a: [string, string], b: [string, string]) => {
  store.getState().startWire({ end: pinEnd(...a) });
  store.getState().finishWire({ end: pinEnd(...b) });
};

describe('progreso del recorrido guiado', () => {
  it('avanza al colocar el LED y al cerrar el circuito, en cualquier orden y sitio', () => {
    const store = newStore();
    expect(factsOf(store)).toEqual({ broken: false, led: null, missing: [], reversed: false, bigResistor: false });
    expect(autoAdvance('place', factsOf(store))).toBeNull();

    const led = store.getState().place(LED_TYPE, { x: 15, y: 3 })!;
    expect(autoAdvance('place', factsOf(store))).toBe('wire');
    expect(factsOf(store).missing).toHaveLength(2);

    wire(store, [GROUND_ID, 'G'], [led, 'K']);
    expect(factsOf(store).missing).toHaveLength(1);
    expect(autoAdvance('wire', factsOf(store))).toBeNull();
    wire(store, [led, 'A'], [RESISTOR_ID, '2']);
    expect(autoAdvance('wire', factsOf(store))).toBe('run');
  });

  it('encaja el LED en el hueco si cayó cerca, y respeta los que están lejos', () => {
    const position = (x: number, y: number) => {
      const store = newStore();
      store.getState().place(LED_TYPE, { x, y });
      settleLed(store);
      return store.getState().history.present.components.at(-1)?.position;
    };
    expect(position(17, -1)).toEqual(LED_SLOT);
    expect(position(30, 10)).toEqual({ x: 30, y: 10 });
  });

  it('detecta el LED al revés y «Hacerlo por mí» lo corrige', () => {
    const store = newStore();
    const led = store.getState().place(LED_TYPE, LED_SLOT)!;
    wire(store, [led, 'K'], [RESISTOR_ID, '2']);
    expect(factsOf(store).reversed).toBe(true);
    solveStep('wire', store);
    expect(factsOf(store)).toMatchObject({ reversed: false, missing: [], broken: false });
    expect(store.getState().history.present.components.filter((c) => c.typeId === LED_TYPE)).toHaveLength(1);
  });

  it('«Hacerlo por mí» completa todos los pasos y se puede deshacer', () => {
    const store = newStore();
    solveStep('place', store);
    solveStep('wire', store);
    solveStep('value', store);
    expect(factsOf(store)).toMatchObject({ missing: [], bigResistor: true });
    store.getState().undo();
    expect(factsOf(store).bigResistor).toBe(false);
  });

  it('si se deshace algo, vuelve al paso que falta', () => {
    const store = newStore();
    expect(shownStep('run', factsOf(store))).toBe('place');
    solveStep('place', store);
    expect(shownStep('value', factsOf(store))).toBe('wire');
    expect(shownStep('help', factsOf(store))).toBe('help');
  });

  it('avisa si se borra una pieza que venía puesta', () => {
    const store = newStore();
    solveStep('place', store);
    store.getState().select(new Set([key('c', RESISTOR_ID)]));
    store.getState().deleteSelection();
    expect(factsOf(store).broken).toBe(true);
    expect(autoAdvance('place', factsOf(store))).toBeNull();
  });
});
