import { Compass } from 'lucide-react';
import { useState } from 'react';
import { t } from '../../app/i18n';
import { editorHref } from '../../app/router';
import { TOUR_STEPS, endTour, useTour } from '../../app/tour';
import type { ProjectSummary } from '../../storage';
import { launchTour } from '../tour/launch';

/** Abre el recorrido guiado; su circuito y sus piezas solo se cargan al empezarlo. */
function useStartTour() {
  const [busy, setBusy] = useState(false);
  const start = () => {
    setBusy(true);
    launchTour().catch(() => setBusy(false));
  };
  return { busy, start };
}

/** Invitación al recorrido en la primera visita, o a seguirlo donde se dejó. */
export function TourCard({ projects }: { readonly projects: readonly ProjectSummary[] }) {
  const tour = useTour();
  const { busy, start } = useStartTour();
  const resume = tour.status === 'active' && projects.some((p) => p.id === tour.projectId) ? tour : null;
  if (!resume && (tour.status !== 'new' || projects.length > 0)) return null;
  return (
    <section aria-labelledby="tour-title" className="flex animate-slide-up flex-wrap items-center gap-x-4 gap-y-3 rounded-lg border border-blue-200 bg-blue-50 p-5">
      <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-blue-100 text-blue-800">
        <Compass size={24} />
      </span>
      <div className="min-w-64 flex-1">
        <h2 id="tour-title" className="text-lg font-semibold text-slate-900">
          {resume ? t('Tienes el recorrido a medias') : t('¿Es tu primera vez aquí?')}
        </h2>
        <p className="text-sm text-slate-700">
          {resume
            ? t('Vas por el paso {0} de {1}.', { 0: TOUR_STEPS.indexOf(resume.step) + 1, 1: TOUR_STEPS.length })
            : t('Enciende tu primer LED en unos tres minutos. El recorrido te dice dónde hacer clic y aprendes a colocar piezas, conectarlas y simular.')}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {resume ? (
          <a href={editorHref(resume.projectId)} className="btn-primary">
            {t('Seguir el recorrido')}
          </a>
        ) : (
          <button type="button" disabled={busy} onClick={start} className="btn-primary">
            {t('Empezar el recorrido')}
          </button>
        )}
        <button type="button" onClick={endTour} className="btn-ghost">
          {resume ? t('Dejarlo') : t('Ahora no')}
        </button>
      </div>
    </section>
  );
}

/** Acceso permanente al recorrido, para repetirlo o hacerlo más tarde. */
export function TourButton() {
  const { busy, start } = useStartTour();
  return (
    <button type="button" disabled={busy} onClick={start} className="btn-ghost px-2">
      <Compass size={16} /> {t('Recorrido guiado')}
    </button>
  );
}
