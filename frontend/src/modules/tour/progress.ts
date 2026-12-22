import type { Netlist } from '@elab/netlist';
import type { Circuit } from '@elab/schema';
import type { TourStep } from '../../app/tour';
import type { EditorStore } from '../../stores/editor-store';
import { pinEnd } from '../../stores/circuit/operations';
import { key } from '../../stores/circuit/selection';

/**
 * En qué punto está el circuito del recorrido. Se deduce siempre del circuito y de la
 * última simulación, nunca de los clics: da igual cómo se haga cada paso, y si se deshace
 * algo el recorrido vuelve al paso que falta.
 */
export const SOURCE_ID = 'v1';
export const RESISTOR_ID = 'r1';
export const GROUND_ID = 'gnd';
export const LED_TYPE = 'semiconductor.led';
/** Hueco del LED, entre la resistencia y la tierra. */
export const LED_SLOT = { x: 14, y: 0 } as const;

export const START_OHMS = 330;
/** Valor que se propone en el paso de cambiar la resistencia, y el mínimo que se da por bueno. */
export const NEXT_OHMS = 3300;
const ENOUGH_OHMS = 1000;

export interface PinRef {
  readonly componentId: string;
  readonly pinId: string;
}
export type Link = readonly [PinRef, PinRef];

export interface TourFacts {
  /** Falta alguna de las piezas que traía el circuito, o sus cables. */
  readonly broken: boolean;
  readonly led: string | null;
  /** Conexiones que faltan para cerrar el circuito. */
  readonly missing: readonly Link[];
  /** El LED está conectado, pero con el ánodo hacia la tierra. */
  readonly reversed: boolean;
  readonly bigResistor: boolean;
}

export function tourFacts(circuit: Circuit, netlist: Netlist): TourFacts {
  const has = (id: string) => circuit.components.some((c) => c.id === id);
  const net = (p: PinRef) => netlist.netOfPin.get(`${p.componentId}:${p.pinId}`);
  const joined = (a: PinRef, b: PinRef) => net(a) !== undefined && net(a) === net(b);
  const pin = (componentId: string, pinId: string): PinRef => ({ componentId, pinId });
  const free = pin(RESISTOR_ID, '2');
  const ground = pin(GROUND_ID, 'G');
  const broken = ![SOURCE_ID, RESISTOR_ID, GROUND_ID].every(has) || !joined(pin(SOURCE_ID, '+'), pin(RESISTOR_ID, '1')) || !joined(pin(SOURCE_ID, '-'), ground);
  const led = circuit.components.find((c) => c.typeId === LED_TYPE)?.id ?? null;
  const ohms = Number(circuit.components.find((c) => c.id === RESISTOR_ID)?.props['resistance']);
  const rest = { broken, led, bigResistor: ohms >= ENOUGH_OHMS };
  if (led === null) return { ...rest, missing: [], reversed: false };
  const [anode, cathode] = [pin(led, 'A'), pin(led, 'K')];
  const links: Link[] = [
    [free, anode],
    [cathode, ground],
  ];
  return { ...rest, missing: links.filter(([a, b]) => !joined(a, b)), reversed: joined(cathode, free) || joined(anode, ground) };
}

/** Paso que se muestra: el guardado, o el anterior que haya dejado de cumplirse. */
export function shownStep(step: TourStep, facts: TourFacts): TourStep {
  if (step !== 'wire' && step !== 'run' && step !== 'value') return step;
  if (facts.led === null) return 'place';
  return step !== 'wire' && facts.missing.length > 0 ? 'wire' : step;
}

/** Paso siguiente si el que se muestra ya está hecho y no hay nada que leer en él. */
export function autoAdvance(shown: TourStep, facts: TourFacts): TourStep | null {
  if (facts.broken) return null;
  if (shown === 'place' && facts.led !== null) return 'wire';
  if (shown === 'wire' && facts.led !== null && facts.missing.length === 0) return 'run';
  return null;
}

/** Encaja en el hueco el LED recién puesto si cayó cerca: así los cables salen rectos. */
export function settleLed(store: EditorStore): void {
  const s = store.getState();
  const led = s.history.present.components.find((c) => c.typeId === LED_TYPE);
  if (!led || led.rotation !== 0 || led.flipped) return;
  const [dx, dy] = [LED_SLOT.x - led.position.x, LED_SLOT.y - led.position.y];
  if ((dx === 0 && dy === 0) || Math.abs(dx) > 6 || Math.abs(dy) > 3) return;
  s.select(new Set([key('c', led.id)]));
  s.move(dx, dy);
}

/** «Hacerlo por mí»: la edición del paso, con las mismas acciones del editor (se puede deshacer). */
export function solveStep(shown: TourStep, store: EditorStore): void {
  const s = store.getState();
  s.setTool({ kind: 'select' });
  if (shown === 'place') s.place(LED_TYPE, LED_SLOT);
  if (shown === 'wire') solveWires(store);
  if (shown === 'value') s.setProperty(RESISTOR_ID, 'resistance', NEXT_OHMS);
}

/** Vuelve a poner el LED en su hueco, bien orientado y conectado. */
function solveWires(store: EditorStore): void {
  const s = store.getState();
  const leds = s.history.present.components.filter((c) => c.typeId === LED_TYPE);
  s.select(new Set(leds.map((c) => key('c', c.id))));
  s.deleteSelection();
  const led = s.place(LED_TYPE, LED_SLOT);
  if (led === null) return;
  s.startWire({ end: pinEnd(RESISTOR_ID, '2') });
  s.finishWire({ end: pinEnd(led, 'A') });
  s.startWire({ end: pinEnd(led, 'K') });
  s.finishWire({ end: pinEnd(GROUND_ID, 'G') });
}
