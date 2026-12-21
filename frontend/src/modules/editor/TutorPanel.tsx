import { AlertTriangle, BookOpen, CheckCircle2, CircleX, Crosshair, GraduationCap, Info, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatEngineering } from '@elab/component-sdk';
import { resolveType } from '../../app/catalog';
import { t } from '../../app/i18n';
import { tutorialHref } from '../../app/router';
import { expandCircuit } from '../../app/user-parts';
import { key } from '../../stores/circuit/selection';
import { diagnose, findingsFor, type Finding, type PieceFacts, type Severity, type TutorReport } from '../../tutor/tutor';
import { useEditor, useEditorStore } from './editor-context';

const STYLE: Readonly<Record<Severity, string>> = {
  error: 'border-red-200 bg-red-50',
  warning: 'border-amber-200 bg-amber-50',
  info: 'border-blue-200 bg-blue-50',
};

const ICON = { error: CircleX, warning: AlertTriangle, info: Info } as const;
const ICON_COLOR: Readonly<Record<Severity, string>> = { error: 'text-red-800', warning: 'text-amber-800', info: 'text-blue-800' };

/** Diagnóstico del circuito actual; se rehace con cada cambio mientras el panel está abierto. */
function useReport(): TutorReport | string {
  const circuit = useEditor((s) => s.history.present);
  const analysis = useEditor((s) => s.project.simulation.analysis);
  const code = useEditor((s) => s.project.code);
  const damaged = useEditor((s) => s.damaged);
  return useMemo(() => {
    try {
      return diagnose({ circuit: expandCircuit(circuit), analysis, code: code ?? [], resolve: resolveType, damaged: new Set(damaged.keys()) });
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
  }, [circuit, analysis, code, damaged]);
}

/**
 * Tutor: explica en orden qué impide que el circuito funcione, por qué y cómo se arregla.
 * Se actualiza solo: al corregir algo, su tarjeta desaparece.
 */
export function TutorPanel({ onClose }: { readonly onClose: () => void }) {
  const report = useReport();
  const components = useEditor((s) => s.history.present.components);
  const [piece, setPiece] = useState('');
  const asked = components.find((c) => c.id === piece);
  const findings = typeof report === 'string' ? [] : asked ? findingsFor(report, asked.id) : report.findings;
  const facts = typeof report === 'string' || !asked ? undefined : report.pieces.get(asked.id);

  return (
    <dialog open aria-label={t('Tutor')} className="absolute top-2 right-2 bottom-2 left-auto z-20 m-0 flex h-auto max-h-none w-96 max-w-[calc(100%-1rem)] animate-fade-in flex-col rounded-lg border border-slate-300 bg-surface p-0 text-slate-800 shadow-pop">
      <header className="flex items-center gap-2 border-b border-slate-200 px-3 py-2">
        <GraduationCap size={18} className="text-blue-800" />
        <h2 className="flex-1 text-sm font-semibold">{t('Tutor: ¿por qué no funciona?')}</h2>
        <button type="button" onClick={onClose} aria-label={t('Cerrar el tutor')} className="btn-ghost p-1">
          <X size={16} />
        </button>
      </header>
      <div className="border-b border-slate-200 px-3 py-2">
        <label className="flex items-center gap-2 text-xs text-slate-600">
          <span className="shrink-0">{t('Preguntar por')}</span>
          <select value={asked ? piece : ''} onChange={(e) => setPiece(e.target.value)} className="min-w-0 flex-1 rounded border border-slate-300 bg-surface px-2 py-1 text-sm text-slate-900">
            <option value="">{t('Todo el circuito')}</option>
            {components.map((c) => (
              <option key={c.id} value={c.id}>
                {c.ref} · {resolveType(c.typeId)?.name ?? c.typeId}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
        {typeof report === 'string' ? <p className="text-sm text-red-800">{report}</p> : null}
        {facts ? <Facts facts={facts} /> : null}
        {typeof report !== 'string' && findings.length === 0 ? <AllGood asked={asked?.ref} /> : null}
        {findings.length > 1 && !asked ? <p className="text-xs text-slate-600">{t('Empieza por el primero: muchas veces los demás son consecuencia suya.')}</p> : null}
        <ol className="space-y-2" aria-label={t('Lo que ha encontrado el tutor')}>
          {findings.map((f, i) => (
            <FindingCard key={f.id} finding={f} index={i + 1} />
          ))}
        </ol>
      </div>
      <footer className="border-t border-slate-200 px-3 py-1.5 text-[11px] text-slate-500">{t('Se analiza en tu navegador, sin enviar nada. Se actualiza al cambiar el circuito.')}</footer>
    </dialog>
  );
}

function AllGood({ asked }: { readonly asked: string | undefined }) {
  return (
    <div className="flex items-start gap-2 rounded-md border border-emerald-200 bg-emerald-50 p-2.5 text-sm text-emerald-800">
      <CheckCircle2 size={16} className="mt-0.5 shrink-0" />
      <p>{asked ? t('No encuentro ningún problema en {0}.', { 0: asked }) : t('No encuentro ningún problema: las conexiones están bien y todo lo que debe funcionar funciona. Si no hace lo que esperabas, revisa los valores de las piezas.')}</p>
    </div>
  );
}

function FindingCard({ finding: f, index }: { readonly finding: Finding; readonly index: number }) {
  const store = useEditorStore();
  const present = useEditor((s) => s.history.present.components);
  // Las piezas de dentro de un bloque no están en el lienzo: no se pueden señalar.
  const visible = f.components.filter((id) => present.some((c) => c.id === id));
  const Icon = ICON[f.severity];
  return (
    <li data-finding={f.id} className={`rounded-md border p-2.5 text-sm ${STYLE[f.severity]}`}>
      <p className="flex items-start gap-1.5 font-semibold text-slate-900">
        <Icon size={16} className={`mt-0.5 shrink-0 ${ICON_COLOR[f.severity]}`} />
        <span>
          {index}. {f.what}
        </span>
      </p>
      <p className="mt-1 text-slate-700">
        <strong className="font-medium">{t('Por qué:')}</strong> {f.why}
      </p>
      <p className="mt-1 text-slate-700">
        <strong className="font-medium">{t('Cómo se arregla:')}</strong> {f.fix}
      </p>
      <div className="mt-1.5 flex flex-wrap gap-3 text-xs font-medium text-blue-800">
        {visible.length > 0 ? (
          <button type="button" className="inline-flex items-center gap-1 hover:underline" onClick={() => store.getState().select(new Set(visible.map((id) => key('c', id))))}>
            <Crosshair size={13} /> {t('Señalar en el lienzo')}
          </button>
        ) : null}
        {f.tutorial ? (
          <a href={tutorialHref(f.tutorial)} target="_blank" rel="noopener" className="inline-flex items-center gap-1 hover:underline">
            <BookOpen size={13} /> {t('Repasar el tema')}
          </a>
        ) : null}
      </div>
    </li>
  );
}

/** Lo que mide el simulador en una pieza: sus terminales, y la tensión y corriente si tiene dos. */
function Facts({ facts }: { readonly facts: PieceFacts }) {
  const known = facts.pins.filter((p) => p.volts !== null);
  if (known.length === 0) return null;
  return (
    <div className="rounded-md border border-slate-200 p-2.5 text-xs text-slate-700" data-testid="tutor-facts">
      <p className="font-medium text-slate-900">
        {facts.ref}
        {facts.working === true ? ` · ${t('funciona')}` : ''}
      </p>
      {facts.voltage !== null ? (
        <p>
          {t('Entre sus terminales:')} {formatEngineering(facts.voltage, 'V', 3)}
          {facts.current !== null ? ` · ${t('corriente:')} ${formatEngineering(facts.current, 'A', 3)}` : ''}
        </p>
      ) : null}
      <p className="text-slate-500">{known.slice(0, 16).map((p) => `${p.pin}: ${formatEngineering(p.volts ?? 0, 'V', 3)}`).join(' · ')}</p>
    </div>
  );
}
