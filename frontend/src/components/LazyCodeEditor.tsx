import { lazy, Suspense } from 'react';
import type { CodeEditorProps } from './CodeEditor';
import { t } from '../app/i18n';

// CodeMirror pesa ~1 MB sin comprimir: se descarga solo al abrir un editor de código
// (programa de Arduino o Texto Estructurado), no con el editor de circuitos.
const Editor = lazy(() => import('./CodeEditor').then((m) => ({ default: m.CodeEditor })));

export function CodeEditor(props: CodeEditorProps) {
  return (
    <Suspense fallback={<div className="min-h-40 rounded border border-slate-300 bg-slate-50 p-2 text-sm text-slate-500">{t('Cargando el editor de código…')}</div>}>
      <Editor {...props} />
    </Suspense>
  );
}
