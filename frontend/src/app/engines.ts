import { EngineRegistry, ngspiceDescriptor } from '../simulation';

/** Punto único donde la aplicación registra los motores disponibles. */
export const engineRegistry = new EngineRegistry();
engineRegistry.register(ngspiceDescriptor);
