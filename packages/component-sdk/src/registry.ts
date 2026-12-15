import type { ComponentDefinition, EngineId } from './types.js';

/**
 * Registro de tipos de componente. Añadir un componente nuevo es registrar su
 * definición; el editor y los motores consultan este registro y no conocen tipos
 * concretos.
 */
export class ComponentRegistry {
  readonly #defs = new Map<string, ComponentDefinition>();

  register(def: ComponentDefinition): void {
    if (this.#defs.has(def.typeId)) {
      throw new Error(`El componente "${def.typeId}" ya está registrado`);
    }
    this.#defs.set(def.typeId, def);
  }

  registerAll(defs: Iterable<ComponentDefinition>): void {
    for (const def of defs) this.register(def);
  }

  get(typeId: string): ComponentDefinition | undefined {
    return this.#defs.get(typeId);
  }

  has(typeId: string): boolean {
    return this.#defs.has(typeId);
  }

  list(): ComponentDefinition[] {
    return [...this.#defs.values()];
  }

  /** Tipos con modelo para un motor concreto. */
  supportedBy(engine: EngineId): ComponentDefinition[] {
    return this.list().filter((d) => d.models[engine] !== undefined);
  }
}
