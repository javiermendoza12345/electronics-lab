import { AnalogSimulator, EngineRegistry, mnaDescriptor, ngspiceDescriptor } from '../simulation';

/** Punto único donde la aplicación registra los motores disponibles. */
export const engineRegistry = new EngineRegistry();
engineRegistry.register(ngspiceDescriptor);
engineRegistry.register(mnaDescriptor);

let simulator: AnalogSimulator | null = null;

/** Simulador analógico compartido: mantiene vivos los Workers entre ejecuciones. */
export function analogSimulator(): AnalogSimulator {
  simulator ??= new AnalogSimulator();
  return simulator;
}
