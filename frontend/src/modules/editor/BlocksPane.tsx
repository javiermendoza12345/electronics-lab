import type { BoardSpec } from '@elab/arduino';
import { Code, Minimize2, Play } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '../../app/i18n';
import type { BlocksFile, WorkspaceState } from '../../blocks/state';
import type { CodeDiagnostic } from '../../components/CodeEditor';
import { BlocksEditor } from '../../components/LazyBlocksEditor';
import { CodeEditor } from '../../components/LazyCodeEditor';
import { blocksUnit } from '../../stores/blocks-program';
import { boardProgram } from '../../stores/programs';
import { useEditor, useEditorStore } from './editor-context';
import type { RealtimeControls } from './useRealtime';

interface Props {
  readonly boardId: string;
  readonly boardRef: string;
  readonly board: BoardSpec;
  readonly controls: RealtimeControls;
  readonly blocks: BlocksFile;
  readonly sketch: string;
  readonly diagnostics: readonly CodeDiagnostic[];
  readonly expanded: boolean;
  readonly onExpanded: (expanded: boolean) => void;
}

const ignoreCode = () => undefined;

/**
 * Bloques a la izquierda y, a la derecha, el código que generan. Ampliado ocupa toda la
 * ventana: el panel de resultados es bajo para montar un programa.
 */
export function BlocksPane({ boardId, boardRef, board, controls, blocks, sketch, diagnostics, expanded, onExpanded }: Props) {
  const store = useEditorStore();
  const busy = useEditor((s) => s.live.status === 'running' || s.live.status === 'loading');
  const [code, setCode] = useState(true);
  const paneRef = useRef<HTMLDivElement>(null);

  const change = useCallback(
    (workspace: WorkspaceState) => {
      const s = store.getState();
      s.setCode(blocksUnit(boardId, boardProgram(s.project, boardId, board.language), workspace));
    },
    [store, boardId, board.language],
  );

  // Las teclas de los bloques (Supr, Ctrl+Z, Ctrl+C…) no deben llegar a los atajos del circuito,
  // que está detrás. Guardar sí.
  useEffect(() => {
    const pane = paneRef.current;
    if (!pane) return;
    const keep = (e: KeyboardEvent) => {
      const saving = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's';
      if (!saving && e.key !== 'Tab') e.stopPropagation();
    };
    pane.addEventListener('keydown', keep);
    pane.addEventListener('keyup', keep);
    return () => {
      pane.removeEventListener('keydown', keep);
      pane.removeEventListener('keyup', keep);
    };
  }, []);

  return (
    <div ref={paneRef} tabIndex={-1} className={`@container flex flex-col outline-none ${expanded ? 'fixed inset-0 z-40 bg-surface' : 'h-full min-h-0'}`} data-testid="blocks-pane">
      {expanded ? (
        <header className="flex shrink-0 items-center gap-2 border-b border-slate-200 bg-slate-50 px-3 py-1.5">
          <h2 className="mr-auto text-sm font-semibold text-slate-800">{t('Bloques de {0}', { 0: boardRef })}</h2>
          <button type="button" aria-pressed={code} onClick={() => setCode(!code)} className="tool-btn gap-1 text-sm" title={t('Muestra u oculta el código Arduino que generan los bloques')}>
            <Code size={14} /> {t('Ver código')}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              onExpanded(false);
              void controls.start();
            }}
            className="btn bg-emerald-600 py-1 text-white shadow-sm hover:bg-emerald-700"
            title={t('Compila el programa y lo ejecuta en el circuito')}
          >
            <Play size={14} /> {t('Probar en el circuito')}
          </button>
          <button type="button" onClick={() => onExpanded(false)} className="btn btn-secondary py-1">
            <Minimize2 size={14} /> {t('Volver al circuito')}
          </button>
        </header>
      ) : null}
      <div className={`flex min-h-0 flex-1 gap-2 ${expanded ? 'p-2' : ''}`}>
        <div className="min-w-0 flex-1">
          <BlocksEditor value={blocks.workspace} onChange={change} board={board} label={t('Programa de bloques de {0}', { 0: boardRef })} />
        </div>
        {/* Sin ampliar, el código solo cabe al lado en pantallas anchas. */}
        {code || !expanded ? (
          <div className={expanded ? 'w-[36%] max-w-xl min-w-64' : 'hidden w-80 @4xl:block'}>
            <CodeEditor label={t('Código que generan los bloques de {0}', { 0: boardRef })} language="cpp" value={sketch} diagnostics={diagnostics} onChange={ignoreCode} readOnly />
          </div>
        ) : null}
      </div>
    </div>
  );
}
