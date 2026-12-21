import { cpp } from '@codemirror/lang-cpp';
import { python } from '@codemirror/lang-python';
import { StreamLanguage } from '@codemirror/language';
import { lintGutter, setDiagnostics, type Diagnostic } from '@codemirror/lint';
import { Compartment, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { basicSetup } from 'codemirror';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { debugGutter, showBreakpoints, showCurrentLine } from './debug-gutter';
import { textDelta } from '../stores/diff/text-delta';

export interface CodeEditorProps {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly label: string;
  /** Lenguaje del resaltado: C++ (Arduino), Python (MicroPython) o Texto Estructurado (PLC). */
  readonly language?: 'cpp' | 'python' | 'st';
  /** Errores y avisos marcados en el texto (líneas desde 1). */
  readonly diagnostics?: readonly CodeDiagnostic[];
  /** Con depurador: puntos de parada y línea donde está detenido el programa. */
  readonly debug?: EditorDebug;
  readonly readOnly?: boolean;
}

export interface EditorDebug {
  readonly breakpoints: readonly number[];
  readonly onBreakpoints: (lines: readonly number[]) => void;
  readonly line: number | null;
}

export interface CodeDiagnostic {
  readonly line: number;
  /** Columna desde 1; 0 marca la línea entera. */
  readonly column: number;
  readonly severity: 'error' | 'warning' | 'info';
  readonly message: string;
}

function toCodeMirror(doc: EditorState['doc'], list: readonly CodeDiagnostic[]): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const d of list) {
    if (d.line < 1 || d.line > doc.lines) continue;
    const line = doc.line(d.line);
    const from = d.column > 0 ? Math.min(line.from + d.column - 1, line.to) : line.from;
    // Desde la columna hasta el final de la palabra (o la línea entera).
    const rest = doc.sliceString(from, line.to);
    const word = d.column > 0 ? /^\w+|^./.exec(rest)?.[0].length ?? 0 : line.to - line.from;
    out.push({ from, to: Math.min(from + Math.max(word, 1), line.to), severity: d.severity, message: d.message });
  }
  return out;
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

const LANGUAGES = { cpp, python, st: () => structuredText } as const;
const editable = new Compartment();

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
export function CodeEditor({ value, onChange, label, language = 'cpp', diagnostics, debug, readOnly = false }: CodeEditorProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const onBreakpointsRef = useRef(debug?.onBreakpoints);
  useLayoutEffect(() => {
    onChangeRef.current = onChange;
    onBreakpointsRef.current = debug?.onBreakpoints;
  }, [onChange, debug?.onBreakpoints]);
  const debuggable = debug !== undefined;
  const breakpoints = debug?.breakpoints;
  const line = debug?.line ?? null;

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
          lintGutter(),
          debuggable ? debugGutter((lines) => onBreakpointsRef.current?.(lines)) : [],
          editable.of(EditorState.readOnly.of(false)),
          LANGUAGES[language](),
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
  }, [label, language, debuggable]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    // Solo el tramo distinto: así el cursor no salta cuando el cambio lo hace otra persona.
    const delta = textDelta(view.state.doc.toString(), value);
    if (delta) view.dispatch({ changes: delta });
  }, [value]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch(setDiagnostics(view.state, toCodeMirror(view.state.doc, diagnostics ?? [])));
  }, [diagnostics, value]);

  // Si el documento cambia desde fuera (otro ejemplo), los puntos de parada se vuelven a poner.
  useEffect(() => {
    if (viewRef.current && breakpoints) showBreakpoints(viewRef.current, breakpoints);
  }, [breakpoints]);

  useEffect(() => {
    if (viewRef.current && debuggable) showCurrentLine(viewRef.current, line);
  }, [line, debuggable]);

  useEffect(() => {
    viewRef.current?.dispatch({ effects: editable.reconfigure(EditorState.readOnly.of(readOnly)) });
  }, [readOnly]);

  return <div ref={hostRef} className="paper h-full min-h-0 overflow-hidden rounded-md border border-slate-300" data-testid="code-editor" />;
}
