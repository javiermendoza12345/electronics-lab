import { AnalogSimulator, createArduinoCompiler, DigitalRunner, type ArduinoCompiler, EngineRegistry, PlcSession, RealtimeSession, avrDescriptor, digitalDescriptor, mnaDescriptor, ngspiceDescriptor, plcDescriptor } from '../simulation';

/** Punto único donde la aplicación registra los motores disponibles. */
export const engineRegistry = new EngineRegistry();
engineRegistry.register(ngspiceDescriptor);
engineRegistry.register(mnaDescriptor);
engineRegistry.register(avrDescriptor);
engineRegistry.register(digitalDescriptor);
engineRegistry.register(plcDescriptor);

let simulator: AnalogSimulator | null = null;

/** Simulador analógico compartido: mantiene vivos los Workers entre ejecuciones. */
export function analogSimulator(): AnalogSimulator {
  simulator ??= new AnalogSimulator();
  return simulator;
}

/** Nueva ejecución en tiempo real (Arduino + circuito) en su propio Worker. */
export function realtimeSession(): RealtimeSession {
  return new RealtimeSession(() => avrDescriptor.createWorker());
}

let digital: DigitalRunner | null = null;

/** Simulador digital compartido. */
export function digitalRunner(): DigitalRunner {
  digital ??= new DigitalRunner();
  return digital;
}

/** Nueva ejecución del PLC (modo RUN) en su propio Worker. */
export function plcSession(): PlcSession {
  return new PlcSession(() => plcDescriptor.createWorker());
}

let compiler: ArduinoCompiler | null = null;

/** Compilador de Arduino (avr-gcc en WebAssembly) compartido: se descarga al primer uso. */
export function arduinoCompiler(): ArduinoCompiler {
  compiler ??= createArduinoCompiler();
  return compiler;
}
