import type { AnalogCircuit, Element } from '@elab/analog';
import { partDefinition } from '@elab/catalog';
import type { LibraryPart } from '@elab/schema';
import { analogSimulator } from '../../../app/engines';
import { SimulationFailure } from '../../../simulation';
import { t } from '../../../app/i18n';

export type PartCheck = { readonly ok: true } | { readonly ok: false; readonly message: string; readonly detail?: string | undefined };

/**
 * Prueba una pieza SPICE en ngspice antes de guardarla: cada puerto a masa por 1 MΩ y un
 * punto de operación. Así un modelo que ngspice no entiende se descubre al importarlo,
 * no al simular el circuito.
 */
export async function checkPart(part: LibraryPart): Promise<PartCheck> {
  if (part.model.kind !== 'spice') return { ok: true };
  let def;
  try {
    def = partDefinition(part);
  } catch (e) {
    return { ok: false, message: t('La pieza no es válida.'), detail: e instanceof Error ? e.message : String(e) };
  }
  const binding = def.models.ngspice;
  const nodes = part.model.ports.map((_, i) => `n${i + 1}`);
  const params = Object.fromEntries(part.params.map((p) => [p.key, p.default]));
  const elements: Element[] = [
    { kind: 'X', name: 'X_PRUEBA', componentId: 'prueba', nodes, subckt: String(binding?.['subckt']), definition: String(binding?.['definition']), params },
    ...nodes.map((n, i): Element => ({ kind: 'R', name: `R_PRUEBA${i + 1}`, componentId: 'prueba', a: n, b: '0', value: 1e6 })),
  ];
  const circuit: AnalogCircuit = { nodes, elements, probes: [] };
  try {
    await analogSimulator().run(circuit, { kind: 'op' }, 'ngspice');
    return { ok: true };
  } catch (e) {
    if (e instanceof SimulationFailure) return { ok: false, message: e.message, detail: e.detail };
    return { ok: false, message: t('Error inesperado del simulador.'), detail: e instanceof Error ? e.message : String(e) };
  }
}
