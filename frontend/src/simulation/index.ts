/**
 * API pública de la capa de simulación para la UI. La UI importa solo desde aquí;
 * los motores concretos y sus Workers son detalles internos.
 */
export * from './core';
export { ngspiceDescriptor } from './engines/ngspice/descriptor';
export { mnaDescriptor } from './engines/mna/descriptor';
export type { SpiceInput, SpiceResult, SpiceVector } from './engines/ngspice/ngspice-engine';
export { AnalogSimulator, SimulationFailure, type AnalogEngineId, type AnalogRun } from './analog/simulator';
export { avrDescriptor } from './engines/avr/descriptor';
export type { RealtimeFrame } from './engines/avr/avr-engine';
export { RealtimeLoadError, RealtimeSession, type RealtimeHandlers } from './realtime/session';
export { digitalDescriptor } from './engines/digital/descriptor';
export { DigitalRunner, type DigitalRun } from './digital/runner';
export { plcDescriptor } from './engines/plc/descriptor';
export type { PlcFrame, PlcWatch } from './engines/plc/plc-engine';
export { compileDiagnostics } from './engines/plc/plc-engine';
export { PlcLoadError, PlcSession, type PlcHandlers } from './plc/session';
export { ArduinoCompiler, createArduinoCompiler, type CompileOutcome } from './compiler/arduino-compiler';
export type { CompilerStage } from './engines/avr-gcc/protocol';
export { desktopSpice } from './engines/ngspice/native';
