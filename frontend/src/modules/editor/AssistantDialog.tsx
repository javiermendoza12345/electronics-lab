import { AlertTriangle, Check, CircleX, Copy, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { allTypes, editContext, resolveType } from '../../app/catalog';
import { t } from '../../app/i18n';
import { draftFrom, type Draft } from '../../assistant/draft';
import { recipePrompt, repairPrompt } from '../../assistant/prompt';
import { CircuitLayers } from '../../components/CircuitLayers';
import { circuitBounds } from '../../stores/circuit/geometry';
import { fitViewport } from '../../stores/editor-store';
import { GRID_PX } from './CircuitCanvas';
import { useEditorStore } from './editor-context';
import { Modal } from './parts/Modal';
import { withArtBounds } from './realistic/RealisticArt';

const EXAMPLES = [t('Un LED que parpadea cada segundo con un Arduino Uno'), t('Un detector de oscuridad con LDR y transistor que enciende un LED'), t('Un filtro paso bajo RC de 1 kHz con un generador y un osciloscopio')];

const FIELD = 'w-full rounded border border-slate-300 bg-surface px-2 py-1.5 text-slate-900';

/**
 * Asistente: de una descripción a un circuito montado. La aplicación prepara las instrucciones
 * y comprueba la respuesta; el modelo de lenguaje lo pone la persona, en el chat que prefiera.
 */
export default function AssistantDialog({ onClose }: { readonly onClose: () => void }) {
  const store = useEditorStore();
  const [description, setDescription] = useState('');
  const [reply, setReply] = useState('');
  const types = useMemo(() => allTypes(), []);
  const draft = useMemo((): Draft | null => (reply.trim() === '' ? null : draftFrom(reply, editContext, types, withArtBounds)), [reply, types]);

  const add = () => {
    if (draft?.kind !== 'ready') return;
    store.getState().assemble(draft.built);
    const s = store.getState();
    s.setViewport(fitViewport(s.history.present, s.viewSize, GRID_PX, (c) => circuitBounds(c, resolveType)));
    onClose();
  };

  return (
    <Modal
      wide
      title={t('Armar un circuito desde una descripción')}
      onClose={onClose}
      footer={
        <button type="button" className="btn-primary" disabled={draft?.kind !== 'ready'} onClick={add}>
          <Plus size={16} /> {t('Añadir al circuito')}
        </button>
      }
    >
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-5">
          <section className="space-y-2">
            <label className="block space-y-1">
              <span className="font-semibold text-slate-800">{t('1. Describe el circuito')}</span>
              <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={4} maxLength={4000} placeholder={t('Qué debe hacer, con qué se alimenta y qué piezas quieres usar.')} className={FIELD} />
            </label>
            <ul className="flex flex-wrap gap-1.5" aria-label={t('Ejemplos')}>
              {EXAMPLES.map((e) => (
                <li key={e}>
                  <button type="button" onClick={() => setDescription(e)} className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-left text-xs text-slate-700 hover:bg-slate-100">
                    {e}
                  </button>
                </li>
              ))}
            </ul>
          </section>
          <section className="space-y-2">
            <h3 className="font-semibold text-slate-800">{t('2. Pásaselo a tu asistente de IA')}</h3>
            <p className="text-slate-600">{t('Copia las instrucciones y pégalas en el chat de IA que uses. Llevan tu descripción y la lista de piezas del simulador; la aplicación no envía nada.')}</p>
            <CopyButton label={t('Copiar instrucciones')} disabled={description.trim() === ''} text={() => recipePrompt(description, types)} />
          </section>
          <label className="block space-y-1">
            <span className="font-semibold text-slate-800">{t('3. Pega aquí su respuesta')}</span>
            <textarea value={reply} onChange={(e) => setReply(e.target.value)} rows={7} spellCheck={false} className={`${FIELD} font-mono text-xs`} />
          </label>
        </div>
        <section aria-label={t('Resultado')} aria-live="polite" className="min-w-0 space-y-3">
          {draft ? <Outcome draft={draft} /> : <p className="flex h-full min-h-40 items-center justify-center rounded border border-dashed border-slate-300 p-6 text-center text-slate-500">{t('Aquí verás el circuito antes de añadirlo.')}</p>}
        </section>
      </div>
    </Modal>
  );
}

function Outcome({ draft }: { readonly draft: Draft }) {
  if (draft.kind === 'refused') {
    return (
      <div className="rounded-md border border-amber-200 bg-amber-50 p-3">
        <p className="font-semibold text-slate-900">{t('El asistente dice que no se puede hacer con estas piezas')}</p>
        <p className="mt-1 text-slate-700">{draft.reason}</p>
      </div>
    );
  }
  if (draft.kind === 'problems') {
    return (
      <div role="alert" className="space-y-2 rounded-md border border-red-200 bg-red-50 p-3">
        <p className="flex items-center gap-1.5 font-semibold text-slate-900">
          <CircleX size={16} className="text-red-800" /> {t('La respuesta no se puede montar')}
        </p>
        <ul className="list-disc space-y-1 pl-5 text-slate-700">
          {draft.problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
        <p className="text-slate-600">{t('Pega esta corrección en el mismo chat y trae la respuesta nueva.')}</p>
        <CopyButton label={t('Copiar corrección')} text={() => repairPrompt(draft.problems)} />
      </div>
    );
  }
  const { recipe, built, findings } = draft;
  const bounds = circuitBounds(built.circuit, resolveType);
  const pad = 3;
  return (
    <>
      {recipe.title === '' ? null : <h3 className="font-semibold text-slate-800">{recipe.title}</h3>}
      {bounds ? (
        <svg
          viewBox={`${bounds.x - pad} ${bounds.y - pad} ${bounds.width + 2 * pad} ${bounds.height + 2 * pad}`}
          role="img"
          aria-label={t('Vista previa del circuito')}
          className="paper h-auto max-h-96 w-full rounded border border-slate-200 bg-surface text-slate-800"
          fill="none"
          stroke="currentColor"
          strokeWidth={0.15}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <CircuitLayers circuit={built.circuit} nets />
        </svg>
      ) : null}
      {recipe.explanation === '' ? null : <p className="whitespace-pre-line text-slate-700">{recipe.explanation}</p>}
      {recipe.programs.length > 0 ? <p className="text-slate-600">{t('Incluye el programa de {0}. Revísalo en la pestaña Programa.', { 0: recipe.programs.map((p) => p.ref).join(', ') })}</p> : null}
      {findings.length > 0 ? (
        <div className="space-y-2 rounded-md border border-amber-200 bg-amber-50 p-3">
          <p className="flex items-center gap-1.5 font-semibold text-slate-900">
            <AlertTriangle size={16} className="text-amber-800" /> {t('Conviene revisar')}
          </p>
          <ul className="list-disc space-y-1 pl-5 text-slate-700">
            {findings.map((f) => (
              <li key={f.id}>
                {f.what} {f.fix}
              </li>
            ))}
          </ul>
          <CopyButton label={t('Copiar corrección')} text={() => repairPrompt(findings.map((f) => `${f.what} ${f.fix}`), true)} />
        </div>
      ) : null}
    </>
  );
}

/** Copia un texto; si el navegador no deja, lo muestra para copiarlo a mano. */
function CopyButton({ label, text, disabled = false }: { readonly label: string; readonly text: () => string; readonly disabled?: boolean }) {
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState<string | null>(null);
  const copy = async () => {
    const value = text();
    try {
      await navigator.clipboard.writeText(value);
      setManual(null);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setManual(value);
    }
  };
  return (
    <>
      <button type="button" className="btn-secondary" disabled={disabled} onClick={() => void copy()}>
        {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? t('Copiado') : label}
      </button>
      {manual === null ? null : <textarea readOnly value={manual} rows={4} aria-label={t('Texto para copiar a mano')} onFocus={(e) => e.currentTarget.select()} className={`${FIELD} font-mono text-xs`} />}
    </>
  );
}
