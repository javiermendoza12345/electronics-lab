import { LEVELS, LEVEL_LABELS, type Tutorial } from '@elab/academy';
import { TUTORIALS } from '@elab/content';
import { ArrowLeft, CheckCircle2, GraduationCap } from 'lucide-react';
import { useEffect, useState } from 'react';
import { dashboardHref, tutorialHref } from '../../app/router';
import { academy, type TutorialProgress } from '../../storage';

const LEVEL_TEXT: Readonly<Record<(typeof LEVELS)[number], string>> = {
  principiante: 'Electricidad básica: tensión, corriente, resistencia, instrumentos y LEDs.',
  intermedio: 'Componentes reactivos, semiconductores, lógica digital y primeros pasos con Arduino.',
  avanzado: 'Circuitos analógicos, periféricos del microcontrolador, PLC y automatización.',
};

/** Índice de la Academia: tutoriales por nivel con el progreso guardado en este navegador. */
export function AcademyPage() {
  const [progress, setProgress] = useState<Map<string, TutorialProgress>>(new Map());
  useEffect(() => {
    let cancelled = false;
    academy()
      .all()
      .then((p) => {
        if (!cancelled) setProgress(p);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6">
      <a href={dashboardHref} className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900">
        <ArrowLeft size={14} /> Panel principal
      </a>
      <header>
        <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
          <GraduationCap size={26} /> Academia
        </h1>
        <p className="text-sm text-slate-600">
          {TUTORIALS.length} tutoriales con su circuito o programa listo para abrir en el simulador, ejercicios con corrección automática y una evaluación. El progreso se guarda solo en este navegador.
        </p>
      </header>
      {LEVELS.map((level) => (
        <section key={level} aria-labelledby={`nivel-${level}`} className="space-y-2">
          <h2 id={`nivel-${level}`} className="text-lg font-semibold text-slate-800">
            {LEVEL_LABELS[level]}
          </h2>
          <p className="text-sm text-slate-500">{LEVEL_TEXT[level]}</p>
          <ul className="grid gap-2 sm:grid-cols-2">
            {TUTORIALS.filter((t) => t.level === level).map((t) => (
              <TutorialCard key={t.id} tutorial={t} progress={progress.get(t.id)} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function TutorialCard({ tutorial, progress }: { readonly tutorial: Tutorial; readonly progress: TutorialProgress | undefined }) {
  const done = progress?.exercises.filter((id) => tutorial.exercises.some((e) => e.id === id)).length ?? 0;
  const passed = progress?.quiz?.passed === true;
  return (
    <li>
      <a href={tutorialHref(tutorial.id)} className="block h-full rounded border border-slate-200 bg-white p-3 hover:border-blue-400 hover:bg-blue-50/40" data-tutorial={tutorial.id}>
        <span className="block font-medium text-slate-900">
          {tutorial.order}. {tutorial.title}
        </span>
        <span className="mt-1 block text-sm text-slate-600">{tutorial.summary}</span>
        <span className="mt-2 flex flex-wrap gap-2 text-xs">
          <span className={done === tutorial.exercises.length ? 'text-emerald-700' : 'text-slate-500'}>
            Ejercicios: {done}/{tutorial.exercises.length}
          </span>
          {passed ? (
            <span className="inline-flex items-center gap-1 text-emerald-700">
              <CheckCircle2 size={12} /> Evaluación aprobada
            </span>
          ) : null}
        </span>
      </a>
    </li>
  );
}
