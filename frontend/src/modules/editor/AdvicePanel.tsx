import { AlertTriangle, BookOpen, Flame } from 'lucide-react';
import { useMemo } from 'react';
import { tutorialHref } from '../../app/router';
import { adviseCircuit, type Advice } from '../../stores/advice';
import { key } from '../../stores/circuit/selection';
import { useEditor, useEditorStore } from './editor-context';
import { t } from '../../app/i18n';

const NONE: readonly Advice[] = [];

/** Avisos didácticos del último resultado analógico, solo mientras corresponda al circuito actual. */
export function useAdvice(): readonly Advice[] {
  const output = useEditor((s) => (s.output !== null && s.output.circuitRevision === s.circuitRevision ? s.output : null));
  const components = useEditor((s) => s.history.present.components);
  const ambient = useEditor((s) => s.project.simulation.ambient);
  return useMemo(() => (output ? adviseCircuit(components, output.circuit, output.result, ambient, output.heat) : NONE), [output, components, ambient]);
}

/** Gravedad del peor aviso de cada componente, para marcarlo en el lienzo. */
export function adviceMarks(advice: readonly Advice[]): ReadonlyMap<string, Advice['severity']> {
  const out = new Map<string, Advice['severity']>();
  for (const a of advice) if (out.get(a.componentId) !== 'danger') out.set(a.componentId, a.severity);
  return out;
}

/** Lista de avisos con su explicación y el tutorial de la Academia que lo enseña. */
export function AdvicePanel({ advice }: { readonly advice: readonly Advice[] }) {
  const store = useEditorStore();
  if (advice.length === 0) return null;
  return (
    <section aria-label={t('Avisos del circuito')} className="mb-3 space-y-1.5">
      {advice.map((a) => {
        const danger = a.severity === 'danger';
        return (
          <div key={a.id} data-advice={a.id} className={`flex items-start gap-2 rounded-md border px-2.5 py-1.5 text-xs ${danger ? 'border-red-200 bg-red-50 text-red-800' : 'border-amber-200 bg-amber-50 text-amber-800'}`}>
            {danger ? <Flame size={16} className="mt-0.5 shrink-0" /> : <AlertTriangle size={16} className="mt-0.5 shrink-0" />}
            <div className="min-w-0 flex-1">
              <button type="button" className="font-semibold hover:underline" title={t('Seleccionar la pieza en el esquema')} onClick={() => store.getState().select(new Set([key('c', a.componentId)]))}>
                {a.title}
              </button>
              <span className="ml-1">{a.detail}</span>
            </div>
            <a href={tutorialHref(a.tutorial.id)} target="_blank" rel="noopener" className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 font-medium underline-offset-2 hover:underline" title={t('Abrir el tutorial «{0}» en otra pestaña', { 0: a.tutorial.title })}>
              <BookOpen size={13} /> {t('Tutorial:')} {a.tutorial.title}
            </a>
          </div>
        );
      })}
    </section>
  );
}
