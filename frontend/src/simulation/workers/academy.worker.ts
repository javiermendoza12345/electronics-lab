/// <reference lib="webworker" />
import { verifyProject, type Check, type VerifyLang } from '@elab/academy';
import { Project } from '@elab/schema';

/**
 * Corrección de los ejercicios de la Academia: valida el proyecto con el esquema y ejecuta
 * sus comprobaciones con los mismos motores que el simulador, fuera del hilo principal.
 */
const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.onmessage = (event: MessageEvent<{ readonly id: number; readonly project: unknown; readonly checks: readonly Check[]; readonly lang?: VerifyLang }>) => {
  const { id, project, checks, lang = 'es' } = event.data;
  const parsed = Project.safeParse(project);
  if (!parsed.success) {
    scope.postMessage({ id, error: lang === 'en' ? 'The project is not valid.' : 'El proyecto no es válido.' });
    return;
  }
  try {
    scope.postMessage({ id, results: verifyProject(parsed.data, checks, lang) });
  } catch (e) {
    scope.postMessage({ id, error: e instanceof Error ? e.message : String(e) });
  }
};
