import type { AnalysisKind, EngineDescriptor, EngineId } from './engine';

/** Registro de motores disponibles. El editor elige motor por capacidades, no por nombre. */
export class EngineRegistry {
  readonly #engines = new Map<EngineId, EngineDescriptor>();

  register(descriptor: EngineDescriptor): void {
    if (this.#engines.has(descriptor.id)) throw new Error(`El motor "${descriptor.id}" ya está registrado`);
    this.#engines.set(descriptor.id, descriptor);
  }

  get(id: EngineId): EngineDescriptor | undefined {
    return this.#engines.get(id);
  }

  list(): EngineDescriptor[] {
    return [...this.#engines.values()];
  }

  /**
   * Motores capaces de simular todos los tipos de componente dados con el análisis
   * pedido. Si no hay ninguno, la UI debe explicar qué componente falta, nunca
   * inventar un resultado.
   */
  candidates(typeIds: Iterable<string>, analysis: AnalysisKind): EngineDescriptor[] {
    const types = [...new Set(typeIds)];
    return this.list().filter(
      (e) => e.capabilities.analyses.includes(analysis) && types.every((t) => e.capabilities.supportedTypeIds.has(t)),
    );
  }

  /** Tipos que ningún motor con ese análisis soporta. */
  unsupported(typeIds: Iterable<string>, analysis: AnalysisKind): string[] {
    const engines = this.list().filter((e) => e.capabilities.analyses.includes(analysis));
    return [...new Set(typeIds)].filter((t) => !engines.some((e) => e.capabilities.supportedTypeIds.has(t)));
  }
}
