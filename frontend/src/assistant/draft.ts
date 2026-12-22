import type { ComponentDefinition } from '@elab/component-sdk';
import { expandCircuit } from '../app/user-parts';
import { t } from '../app/i18n';
import type { EditContext } from '../stores/circuit/operations';
import { diagnose, type Finding } from '../tutor/tutor';
import { buildCircuit, type BuiltCircuit } from './build';
import type { Measure } from './place';
import { readRecipe, type Recipe } from './recipe';

/** Lo que resulta de una respuesta del modelo: un circuito montado o el motivo de que no lo haya. */
export type Draft =
  | { readonly kind: 'ready'; readonly recipe: Recipe; readonly built: BuiltCircuit; readonly findings: readonly Finding[] }
  | { readonly kind: 'problems'; readonly problems: readonly string[] }
  | { readonly kind: 'refused'; readonly reason: string };

/**
 * De la respuesta del modelo al circuito montado: leer, comprobar, dibujar y pasar el tutor.
 * No sabe de dónde viene el texto, así que sirve para cualquier modelo.
 */
export function draftFrom(reply: string, ctx: EditContext, types: readonly ComponentDefinition[], measure?: Measure): Draft {
  const read = readRecipe(reply, ctx.resolve, types);
  if (!read.ok) return 'refusal' in read ? { kind: 'refused', reason: read.refusal } : { kind: 'problems', problems: read.problems };
  try {
    const built = buildCircuit(read.recipe, ctx, measure);
    const errors = built.diagnostics.filter((d) => d.severity === 'error');
    if (errors.length > 0) return { kind: 'problems', problems: errors.map((d) => d.message) };
    return { kind: 'ready', recipe: read.recipe, built, findings: review(built, ctx) };
  } catch (e) {
    return { kind: 'problems', problems: [t('No se pudo dibujar el circuito: {0}', { 0: e instanceof Error ? e.message : String(e) })] };
  }
}

/** Lo que el tutor ve mal en el circuito: se puede insertar igual, pero conviene saberlo antes. */
function review(built: BuiltCircuit, ctx: EditContext): Finding[] {
  try {
    const report = diagnose({ circuit: expandCircuit(built.circuit), analysis: built.simulation.analysis, code: built.code, resolve: ctx.resolve });
    return report.findings.filter((f) => f.severity !== 'info');
  } catch {
    // Un circuito que el tutor no sabe analizar no es por eso incorrecto.
    return [];
  }
}
