import { AlertTriangle, ArrowLeft, ArrowRight, Check, CheckCircle2, Eye, Lightbulb, RotateCcw, ZoomIn } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Circuit } from '@elab/schema';
import { resolveType } from '../../../app/catalog';
import { t } from '../../../app/i18n';
import { Modal } from '../parts/Modal';
import { MAX_BOARDS, type BoardSize } from './board';
import { BreadboardView } from './BreadboardView';
import { breadboardPlan, checkPlan, type BreadboardPlan } from './plan';
import { loadStep, planKey, saveStep } from './progress';
import { buildSteps, wireColors, type BuildStep } from './steps';

function StepList({ steps, current, onSelect }: { readonly steps: readonly BuildStep[]; readonly current: number; readonly onSelect: (i: number) => void }) {
  const active = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // Con llaves: los navegadores nuevos devuelven una promesa, y React la tomaría por la limpieza.
    void active.current?.scrollIntoView({ block: 'nearest' });
  }, [current]);
  return (
    <ol aria-label={t('Pasos del montaje')} className="min-h-24 flex-1 space-y-0.5 overflow-y-auto rounded border border-slate-200 p-1 text-xs">
      {steps.map((s, i) => (
        <li key={s.id}>
          {s.group === steps[i - 1]?.group ? null : <p className="px-1.5 pb-0.5 pt-1.5 text-[11px] font-semibold text-slate-500">{s.group}</p>}
          <button ref={i === current ? active : null} type="button" aria-current={i === current ? 'step' : undefined} onClick={() => onSelect(i)} className={`flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left ${i === current ? 'bg-blue-50 font-semibold text-blue-800' : 'text-slate-700 hover:bg-slate-100'}`}>
            {i < current ? <Check size={13} className="shrink-0 text-emerald-600" aria-label={t('hecho')} /> : <span className="w-[13px] shrink-0 text-center text-slate-400">{i + 1}</span>}
            <span className="min-w-0 flex-1 truncate">{s.title}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}

function StepCard({ step, index, count }: { readonly step: BuildStep; readonly index: number; readonly count: number }) {
  return (
    <section aria-live="polite" aria-label={t('Paso actual')} className="space-y-1.5">
      <p className="text-xs text-slate-500">{t('Paso {0} de {1}', { 0: index + 1, 1: count })}</p>
      <progress className="block h-1.5 w-full appearance-none overflow-hidden rounded [&::-moz-progress-bar]:bg-blue-600 [&::-webkit-progress-bar]:bg-slate-200 [&::-webkit-progress-value]:bg-blue-600" max={count} value={index + 1} aria-label={t('Avance del montaje')} />
      <h3 className="font-semibold text-slate-800">{step.title}</h3>
      <p className="text-slate-700">{step.text}</p>
      {step.bands ? (
        <svg viewBox="0 0 60 12" className="h-5 w-24" aria-hidden="true">
          <rect width="60" height="12" rx="4" fill="#e7d3a8" />
          {step.bands.map((c, i) => (
            <rect key={i} x={i === 3 ? 48 : 9 + i * 10} width="4" height="12" fill={c} />
          ))}
        </svg>
      ) : null}
      {step.tips.map((tip) => (
        <p key={tip} className="flex gap-1.5 text-xs text-slate-600">
          <Lightbulb size={14} className="mt-0.5 shrink-0 text-amber-600" /> {tip}
        </p>
      ))}
    </section>
  );
}

function Guide({ plan, projectId, name }: { readonly plan: BreadboardPlan; readonly projectId: string; readonly name: string }) {
  const steps = useMemo(() => buildSteps(plan), [plan]);
  const key = useMemo(() => planKey(steps), [steps]);
  const colors = useMemo(() => wireColors(plan), [plan]);
  const [index, setIndex] = useState(() => loadStep(projectId, key, steps.length));
  const [zoom, setZoom] = useState(plan.board.size === 830);
  const [finished, setFinished] = useState(false);
  const go = useCallback(
    (i: number) => {
      const next = Math.max(0, Math.min(steps.length - 1, i));
      setIndex(next);
      setFinished(false);
      saveStep(projectId, key, next);
    },
    [steps, projectId, key],
  );
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLSelectElement || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      e.stopPropagation();
      go(index + (e.key === 'ArrowRight' ? 1 : -1));
    };
    globalThis.addEventListener('keydown', onKey, true);
    return () => globalThis.removeEventListener('keydown', onKey, true);
  }, [go, index]);
  const step = steps[index];
  if (!step) return null;
  const last = index === steps.length - 1;
  return (
    <div className="grid gap-4 md:grid-cols-[13fr_7fr]">
      <div>
        <BreadboardView plan={plan} colors={colors} done={steps.slice(0, index)} step={finished ? null : step} zoom={zoom && !finished} name={name} />
        <div className="mt-2 flex flex-wrap gap-2 text-xs">
          <button type="button" aria-pressed={zoom} onClick={() => setZoom(!zoom)} className={`btn-secondary flex items-center gap-1 px-2 py-1 ${zoom ? 'ring-1 ring-blue-500' : ''}`}>
            <ZoomIn size={14} /> {t('Acercar al paso')}
          </button>
          <button type="button" aria-pressed={finished} onClick={() => setFinished(!finished)} className={`btn-secondary flex items-center gap-1 px-2 py-1 ${finished ? 'ring-1 ring-blue-500' : ''}`}>
            <Eye size={14} /> {t('Ver terminado')}
          </button>
          <button type="button" disabled={index === 0} onClick={() => go(0)} className="btn-secondary flex items-center gap-1 px-2 py-1 disabled:opacity-40">
            <RotateCcw size={14} /> {t('Empezar de nuevo')}
          </button>
        </div>
      </div>
      <div className="flex min-h-0 min-w-0 flex-col gap-3 md:h-[calc(56vh+2.4rem)]">
        <StepCard step={step} index={index} count={steps.length} />
        <div className="flex gap-2">
          <button type="button" disabled={index === 0} onClick={() => go(index - 1)} className="btn-secondary flex items-center gap-1 px-3 py-1 disabled:opacity-40">
            <ArrowLeft size={14} /> {t('Anterior')}
          </button>
          {last ? (
            <output className="flex items-center gap-1 text-xs font-medium text-emerald-800">
              <CheckCircle2 size={16} /> {t('Montaje completo')}
            </output>
          ) : (
            <button type="button" onClick={() => go(index + 1)} className="btn-primary flex flex-1 items-center justify-center gap-1 px-3 py-1">
              {t('Hecho, siguiente')} <ArrowRight size={14} />
            </button>
          )}
        </div>
        <StepList steps={steps} current={index} onSelect={go} />
      </div>
    </div>
  );
}

/** Ventana que guía el montaje del circuito en una protoboard de verdad, cable por cable. */
export default function BreadboardGuide({ circuit, name, projectId, onClose }: { readonly circuit: Circuit; readonly name: string; readonly projectId: string; readonly onClose: () => void }) {
  const [size, setSize] = useState<BoardSize | 'auto'>('auto');
  const plan = useMemo(() => breadboardPlan(circuit, resolveType, size), [circuit, size]);
  const problems = useMemo(() => (plan ? checkPlan(plan) : []), [plan]);
  const empty = plan !== null && plan.parts.length === 0 && plan.wires.length === 0;
  const message = plan === null
    ? t('El circuito no cabe en {0} protoboards: mejor diséñale una placa.', { 0: MAX_BOARDS })
    : empty
      ? t('No hay nada que montar: coloca piezas en el esquema y únelas con cables.')
      : problems.length > 0
        ? t('No se ha podido preparar un montaje fiable para este circuito ({0}).', { 0: problems[0] ?? '' })
        : null;
  return (
    <Modal wide title={t('Montaje en protoboard')} onClose={onClose}>
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        <label className="flex items-center gap-1">
          {t('Protoboard')}
          <select aria-label={t('Protoboard')} value={size} onChange={(e) => setSize(e.target.value === 'auto' ? 'auto' : e.target.value === '400' ? 400 : 830)} className="rounded border border-slate-300 bg-transparent px-1 py-0.5">
            <option value="auto">{t('La más pequeña que sirva')}</option>
            <option value="400">{t('400 puntos (30 columnas)')}</option>
            <option value="830">{t('830 puntos (63 columnas)')}</option>
          </select>
        </label>
        {plan && message === null ? (
          <span className="text-slate-500">
            {t('{0} de {1} puntos · {2} piezas · {3} cables', { 0: plan.board.count, 1: plan.board.size, 2: plan.parts.length, 3: plan.wires.length })}
          </span>
        ) : null}
      </div>
      {plan && message === null
        ? plan.bench.warnings.map((w) => (
            <p key={w} className="mb-2 flex gap-2 rounded bg-amber-50 px-2 py-1.5 text-xs text-amber-800">
              <AlertTriangle size={14} className="mt-0.5 shrink-0" /> {w}
            </p>
          ))
        : null}
      {plan && message === null ? <Guide key={`${size}`} plan={plan} projectId={projectId} name={name} /> : <p role="alert" className="text-slate-700">{message}</p>}
    </Modal>
  );
}
