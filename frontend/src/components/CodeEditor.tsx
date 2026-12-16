import { cpp } from '@codemirror/lang-cpp';
import { StreamLanguage } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { basicSetup } from 'codemirror';
import { useEffect, useLayoutEffect, useRef } from 'react';

export interface CodeEditorProps {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly label: string;
  /** Lenguaje del resaltado: C++ (Arduino) o Texto Estructurado (PLC). */
  readonly language?: 'cpp' | 'st';
}

const ST_KEYWORDS = new Set(
  'PROGRAM END_PROGRAM VAR VAR_INPUT VAR_OUTPUT VAR_GLOBAL END_VAR AT IF THEN ELSIF ELSE END_IF CASE OF END_CASE FOR TO BY DO END_FOR WHILE END_WHILE REPEAT UNTIL END_REPEAT EXIT RETURN AND OR XOR NOT MOD TRUE FALSE'.split(' '),
);
const ST_TYPES = new Set('BOOL INT DINT REAL TIME TON TOF TP CTU CTD CTUD R_TRIG F_TRIG SR RS'.split(' '));

/** Resaltado de Texto Estructurado (IEC 61131-3): palabras clave, tipos, tiempos, direcciones y comentarios. */
const structuredText = StreamLanguage.define<{ comment: boolean }>({
  name: 'iec-st',
  startState: () => ({ comment: false }),
  token(stream, state) {
    if (state.comment) {
      state.comment = !stream.skipTo('*)');
      if (!state.comment) stream.match('*)');
      else stream.skipToEnd();
      return 'comment';
    }
    if (stream.match('(*')) {
      state.comment = true;
      return 'comment';
    }
    if (stream.match('//')) {
      stream.skipToEnd();
      return 'comment';
    }
    if (stream.match(/^(T|TIME)#[\w.]+/i)) return 'number';
    if (stream.match(/^%[IQ][XW]?\d+(\.\d+)?/i)) return 'atom';
    if (stream.match(/^\d[\d_]*(\.\d+)?/)) return 'number';
    const word = stream.match(/^[A-Za-z_]\w*/);
    if (word && typeof word !== 'boolean') {
      const w = word[0].toUpperCase();
      if (ST_KEYWORDS.has(w)) return 'keyword';
      if (ST_TYPES.has(w)) return 'typeName';
      return 'variableName';
    }
    stream.next();
    return null;
  },
});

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
 * Editor de código (CodeMirror 6). Va dentro de un shadow root: así CodeMirror usa
 * hojas de estilo construidas (`adoptedStyleSheets`) en vez de insertar un `<style>`, que
 * la política de seguridad de contenidos (`style-src 'self'`) bloquearía.
 */
export function CodeEditor({ value, onChange, label, language = 'cpp' }: CodeEditorProps) {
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
          language === 'st' ? structuredText : cpp(),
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
  }, [label, language]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== value)
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
      });
  }, [value]);

  return <div ref={hostRef} className="paper h-full min-h-0 overflow-hidden rounded-md border border-slate-300" data-testid="code-editor" />;
}
