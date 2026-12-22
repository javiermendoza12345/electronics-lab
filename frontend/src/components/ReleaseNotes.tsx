import { lang, t } from '../app/i18n';
import { changeText, type Release } from '../app/releases';

const day = (iso: string): string => new Date(`${iso}T12:00:00`).toLocaleDateString(lang, { dateStyle: 'long' });

/** Novedades de una o varias versiones, la más nueva primero. */
export function ReleaseNotes({ releases }: { readonly releases: readonly Release[] }) {
  return (
    <div className="space-y-4">
      {releases.map((r) => (
        <section key={r.version} aria-label={t('Versión {0}', { 0: r.version })}>
          <h3 className="text-sm font-semibold text-slate-800">
            {t('Versión {0}', { 0: r.version })} <span className="text-xs font-normal text-slate-500">{day(r.date)}</span>
          </h3>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-slate-600">
            {r.changes.map((c) => (
              <li key={c.es}>{changeText(c)}</li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
