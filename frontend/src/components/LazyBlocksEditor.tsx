import { lazy, Suspense } from 'react';
import { t } from '../app/i18n';
import type { BlocksEditorProps } from './BlocksEditor';

// Blockly pesa ~0,8 MB sin comprimir: se descarga solo al programar con bloques.
const Editor = lazy(() => import('./BlocksEditor').then((m) => ({ default: m.BlocksEditor })));

export function BlocksEditor(props: BlocksEditorProps) {
  return (
    <Suspense fallback={<div className="h-full min-h-40 rounded border border-slate-300 bg-slate-50 p-2 text-sm text-slate-500">{t('Cargando los bloques…')}</div>}>
      <Editor {...props} />
    </Suspense>
  );
}
