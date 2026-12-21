import { LEVELS, type Tutorial } from '@elab/academy';
import { CheckCircle2, GraduationCap } from 'lucide-react';
import { useEffect, useState } from 'react';
import { tutorialHref } from '../../app/router';
import { AppHeader } from '../../components/AppHeader';
import { academy, type TutorialProgress } from '../../storage';
import { LEVEL_LABELS, TUTORIALS } from '../../app/content';
import { t } from '../../app/i18n';

const LEVEL_TEXT: Readonly<Record<(typeof LEVELS)[number], string>> = {
  principiante: t('Electricidad básica: tensión, corriente, resistencia, instrumentos y LEDs.'),
  intermedio: t('Componentes reactivos, semiconductores, lógica digital y primeros pasos con Arduino.'),
  avanzado: t('Circuitos analógicos, periféricos del microcontrolador, PLC y automatización.'),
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
    <div className="min-h-screen">
      <AppHeader section="academy" />
      <main className="mx-auto max-w-6xl space-y-8 px-4 py-8">
      <header className="card animate-slide-up flex items-start gap-4 bg-gradient-to-br from-blue-50 to-transparent p-6">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white">
          <GraduationCap size={26} />
        </span>
        <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">{t('Academia')}</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-600">
          {TUTORIALS.length} {t('tutoriales con su circuito o programa listo para abrir en el simulador, ejercicios con corrección automática y una evaluación. El progreso se guarda solo en este navegador.')}
        </p>
        </div>
      </header>
      {LEVELS.map((level) => (
        <section key={level} aria-labelledby={`nivel-${level}`} className="space-y-2">
          <div className="flex flex-wrap items-baseline gap-x-3">
            <h2 id={`nivel-${level}`} className="text-lg font-semibold text-slate-800">
              {LEVEL_LABELS[level]}
            </h2>
            <p className="text-sm text-slate-500">{LEVEL_TEXT[level]}</p>
          </div>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {TUTORIALS.filter((t) => t.level === level).map((t) => (
              <TutorialCard key={t.id} tutorial={t} progress={progress.get(t.id)} />
            ))}
          </ul>
        </section>
      ))}
      </main>
    </div>
  );
}

function TutorialCard({ tutorial, progress }: { readonly tutorial: Tutorial; readonly progress: TutorialProgress | undefined }) {
  const done = progress?.exercises.filter((id) => tutorial.exercises.some((e) => e.id === id)).length ?? 0;
  const passed = progress?.quiz?.passed === true;
  return (
    <li>
      <a href={tutorialHref(tutorial.id)} className="card group flex h-full flex-col p-4 hover:border-blue-400 hover:shadow-pop" data-tutorial={tutorial.id}>
        <span className="flex items-start gap-3">
          <span className={`flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${done === tutorial.exercises.length && done > 0 ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600'}`} aria-hidden="true">
            {tutorial.order}
          </span>
          <span className="block font-medium text-slate-900 group-hover:text-blue-800">
            <span className="sr-only">{tutorial.order}. </span>
            {tutorial.title}
          </span>
        </span>
        <span className="mt-2 block text-sm text-slate-600">{tutorial.summary}</span>
        <progress
          value={done}
          max={Math.max(1, tutorial.exercises.length)}
          aria-hidden="true"
          className="mt-3 h-1 w-full appearance-none overflow-hidden rounded-full bg-slate-100 [&::-moz-progress-bar]:bg-emerald-500 [&::-webkit-progress-bar]:bg-slate-100 [&::-webkit-progress-value]:bg-emerald-500"
        />
        <span className="mt-2 flex flex-wrap gap-2 text-xs">
          <span className={done === tutorial.exercises.length ? 'text-emerald-800' : 'text-slate-500'}>
            {t('Ejercicios:')} {done}/{tutorial.exercises.length}
          </span>
          {passed ? (
            <span className="inline-flex items-center gap-1 text-emerald-800">
              <CheckCircle2 size={12} /> {t('Evaluación aprobada')}
            </span>
          ) : null}
        </span>
      </a>
    </li>
  );
}
