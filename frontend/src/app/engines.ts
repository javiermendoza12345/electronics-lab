import { AnalogSimulator, createArduinoCompiler, desktopSpice, DigitalRunner, type ArduinoCompiler, EngineRegistry, PlcSession, RealtimeSession, avrDescriptor, digitalDescriptor, mnaDescriptor, ngspiceDescriptor, plcDescriptor } from '../simulation';

/** Punto único donde la aplicación registra los motores disponibles. */
export const engineRegistry = new EngineRegistry();
engineRegistry.register(ngspiceDescriptor);
engineRegistry.register(mnaDescriptor);
engineRegistry.register(avrDescriptor);
engineRegistry.register(digitalDescriptor);
engineRegistry.register(plcDescriptor);

const nativeSpice = desktopSpice();

/** ¿Hay ngspice nativo? Solo en la versión de escritorio, si su instalador lo incluye. */
export const hasNativeSpice = (): Promise<boolean> => nativeSpice?.available() ?? Promise.resolve(false);

let simulator: AnalogSimulator | null = null;

/** Simulador analógico compartido: mantiene vivos los Workers entre ejecuciones. */
export function analogSimulator(): AnalogSimulator {
  simulator ??= new AnalogSimulator({ native: nativeSpice });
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
