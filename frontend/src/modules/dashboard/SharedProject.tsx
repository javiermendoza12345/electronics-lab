import { useEffect, useState } from 'react';
import { dashboardHref, editorHref, replaceRoute } from '../../app/router';
import { decodeShare } from '../../app/share';
import { AppHeader } from '../../components/AppHeader';
import { projects, requestPersistentStorage } from '../../storage';
import { t } from '../../app/i18n';

type Outcome = { readonly ok: true; readonly projectId: string } | { readonly ok: false; readonly lines: readonly string[] };

/**
 * Una importación por enlace y pestaña: React monta el efecto dos veces en desarrollo y
 * el usuario puede volver con Atrás; así no se guardan dos copias del mismo enlace.
 */
const imports = new Map<string, Promise<Outcome>>();

async function importShared(payload: string): Promise<Outcome> {
  let text: string;
  try {
    text = await decodeShare(payload);
  } catch {
    return { ok: false, lines: [t('El enlace está incompleto o dañado. Pide que te lo vuelvan a enviar entero.')] };
  }
  const outcome = await projects().importText(text);
  if (!outcome.ok) return { ok: false, lines: [t('El enlace no contiene un proyecto válido:'), ...outcome.errors.slice(0, 6).map((e) => (e.path ? `${e.message} (${e.path})` : e.message))] };
  void requestPersistentStorage();
  return { ok: true, projectId: outcome.project.id };
}

/** Página de `#/compartir/…`: guarda una copia del proyecto del enlace y lo abre en el editor. */
export function SharedProject({ payload }: { readonly payload: string }) {
  const [error, setError] = useState<readonly string[] | null>(null);
  useEffect(() => {
    let current = imports.get(payload);
    if (!current) {
      current = importShared(payload);
      imports.set(payload, current);
    }
    let alive = true;
    void current.then((r) => {
      if (!alive) return;
      if (r.ok) replaceRoute(editorHref(r.projectId));
      else setError(r.lines);
    });
    return () => {
      alive = false;
    };
  }, [payload]);

  return (
    <div className="min-h-screen">
      <AppHeader section="projects" />
      <main className="mx-auto max-w-xl p-8">
        {error ? (
          <div role="alert" className="card border-red-200 p-4 text-sm text-red-800">
            {error.map((l) => (
              <p key={l}>{l}</p>
            ))}
            <a href={dashboardHref} className="btn-secondary mt-3 inline-flex px-3 py-1">
              {t('Ir a mis proyectos')}
            </a>
          </div>
        ) : (
          <p className="text-slate-600">{t('Abriendo el circuito compartido…')}</p>
        )}
      </main>
    </div>
  );
}
