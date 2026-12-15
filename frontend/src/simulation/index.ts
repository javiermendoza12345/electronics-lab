/**
 * API pública de la capa de simulación para la UI. La UI importa solo desde aquí;
 * los motores concretos y sus Workers son detalles internos.
 */
export * from './core';
export { ngspiceDescriptor } from './engines/ngspice/descriptor';
export type { SpiceInput, SpiceResult, SpiceVector } from './engines/ngspice/ngspice-engine';
