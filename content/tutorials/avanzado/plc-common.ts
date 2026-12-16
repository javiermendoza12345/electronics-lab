import type { PlcStep } from '@elab/academy';
import { PLC_EXAMPLES, START_STOP_FBD, TRAFFIC_FBD } from '@elab/plc';
import type { PlcProgram } from '@elab/schema';

const example = (id: string) => {
  const ex = PLC_EXAMPLES.find((e) => e.id === id);
  if (!ex) throw new Error(`Falta el ejemplo de PLC ${id}`);
  return ex.program;
};

const START_STOP = example('start-stop');
const TRAFFIC = example('traffic-light');

/** Programa de PLC con los tres lenguajes rellenos y el lenguaje activo indicado. */
export function startStopProgram(language: PlcProgram['language'], changes: Partial<PlcProgram> = {}): PlcProgram {
  return { language, cycleMs: 10, process: 'start-stop', st: START_STOP.st ?? '', variables: [...(START_STOP.variables ?? [])], rungs: [...(START_STOP.rungs ?? [])], ...START_STOP_FBD, ...changes };
}

export function trafficProgram(language: PlcProgram['language'], changes: Partial<PlcProgram> = {}): PlcProgram {
  return { language, cycleMs: 10, process: 'traffic-light', st: TRAFFIC.st ?? '', variables: [...(TRAFFIC.variables ?? [])], rungs: [...(TRAFFIC.rungs ?? [])], ...TRAFFIC_FBD, ...changes };
}

/** Bits de entrada del proceso de arranque y paro. */
export const MARCHA = 0;
export const PARO = 1;
export const TERMICO = 2;
/** Salidas del proceso de arranque y paro. */
export const MOTOR = 0;
export const PILOTO_MARCHA = 1;
export const PILOTO_AVERIA = 2;

/** Pulsa y suelta un pulsador del operador. */
export const pulse = (bit: number): PlcStep[] => [{ operate: bit, on: true }, { run: 50 }, { operate: bit, on: false }, { run: 50 }];

/** Marcha con enclavamiento y paro: el comportamiento básico del arranque directo. */
export const START_STOP_STEPS: PlcStep[] = [
  { run: 50 },
  { expectOutput: MOTOR, on: false },
  ...pulse(MARCHA),
  { expectOutput: MOTOR, on: true },
  { expectOutput: PILOTO_MARCHA, on: true },
  { run: 1500 },
  { expectState: 'speed', range: { min: 0.95, max: 1 } },
  ...pulse(PARO),
  { expectOutput: MOTOR, on: false },
];

/** Disparo del relé térmico con el motor en marcha. */
export const THERMAL_TRIP_STEPS: PlcStep[] = [
  { run: 50 },
  ...pulse(MARCHA),
  { expectOutput: MOTOR, on: true },
  { operate: TERMICO, on: true },
  { run: 50 },
  { expectOutput: MOTOR, on: false },
  { expectOutput: PILOTO_AVERIA, on: true },
];
