import { cpp } from '@codemirror/lang-cpp';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { basicSetup } from 'codemirror';
import { useEffect, useLayoutEffect, useRef } from 'react';

export interface CodeEditorProps {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly label: string;
}

const theme = EditorView.theme({
  '&': { height: '100%', fontSize: '12px', backgroundColor: '#ffffff' },
  '.cm-scroller': {
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  },
  '.cm-gutters': {
    backgroundColor: '#f8fafc',
    borderRight: '1px solid #e2e8f0',
  },
});

/**
 * Editor de código C++ (CodeMirror 6). Va dentro de un shadow root: así CodeMirror usa
 * hojas de estilo construidas (`adoptedStyleSheets`) en vez de insertar un `<style>`, que
 * la política de seguridad de contenidos (`style-src 'self'`) bloquearía.
 */
export function CodeEditor({ value, onChange, label }: CodeEditorProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  useLayoutEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const shadow = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
    const parent = document.createElement('div');
    parent.className = 'elab-code';
    shadow.replaceChildren(parent);
    const sheet = new CSSStyleSheet();
    sheet.replaceSync('.elab-code { height: 100%; }');
    shadow.adoptedStyleSheets = [sheet];
    const view = new EditorView({
      root: shadow,
      parent,
      state: EditorState.create({
        doc: value,
        extensions: [
          basicSetup,
          cpp(),
          theme,
          EditorView.contentAttributes.of({ 'aria-label': label }),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) onChangeRef.current(u.state.doc.toString());
          }),
        ],
      }),
    });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // El documento inicial solo se usa al montar; los cambios externos se aplican abajo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [label]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== value)
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
      });
  }, [value]);

  return <div ref={hostRef} className="h-full min-h-0 overflow-hidden rounded border border-slate-300" data-testid="code-editor" />;
}
