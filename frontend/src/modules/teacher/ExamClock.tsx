import { Timer } from 'lucide-react';
import { useEffect } from 'react';
import { finishExam, formatCountdown, isExpired, useExams, useHelpLocked, useNow, useRunningExam } from '../../app/exam';
import { t } from '../../app/i18n';
import { navigate } from '../../app/router';
import { stopSessions } from '../../collab/registry';
import { academy } from '../../storage';

/** Lo que tarda el autoguardado en escribir los últimos cambios al salir del editor. */
const FLUSH_MS = 800;
/** Con menos de esto el reloj se pone en rojo. */
const HURRY_MS = 60_000;

const closing = new Set<string>();

/**
 * Cierra los exámenes a los que se les acaba el tiempo: lleva al alumno a la página de
 * entrega (al salir, el editor guarda) y congela el proyecto tal como estaba. Si el examen es
 * sin ayudas, corta además la edición a la vez con otra persona. No pinta nada.
 */
export function ExamWatcher() {
  const exams = useExams();
  const now = useNow(exams.some((e) => !e.finished));
  useEffect(() => {
    for (const e of exams) {
      if (!isExpired(e, now) || closing.has(e.key)) continue;
      closing.add(e.key);
      navigate(e.href);
      setTimeout(() => {
        academy()
          .freeze(e.key)
          .catch(() => undefined)
          .finally(() => {
            finishExam(e.key, 'timeout');
            // Por si otra navegación (abrir el simulador, por ejemplo) terminó después de la primera.
            navigate(e.href);
            closing.delete(e.key);
          });
      }, FLUSH_MS);
    }
  }, [exams, now]);
  const locked = useHelpLocked();
  useEffect(() => {
    if (locked) stopSessions();
  }, [locked]);
  return null;
}

/** Cuenta atrás del examen en marcha, con enlace a su enunciado; `bare` muestra solo el tiempo. */
export function ExamClock({ bare = false }: { readonly bare?: boolean }) {
  const exam = useRunningExam();
  const now = useNow(exam !== undefined);
  if (!exam) return null;
  // `now` se refresca cada medio segundo: recién empezado puede ser anterior al inicio.
  const left = exam.endsAt - Math.max(now, exam.startedAt);
  return (
    <a
      href={exam.href}
      title={t('Volver al enunciado del examen «{0}»', { 0: exam.title })}
      className={`my-0.5 inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 text-xs font-medium ${left < HURRY_MS ? 'bg-red-600 text-white' : 'bg-amber-100 text-amber-800'}`}
    >
      <Timer size={14} /> {bare ? null : t('Examen')} <span className="font-mono" data-testid="exam-countdown">{formatCountdown(left)}</span>
    </a>
  );
}
