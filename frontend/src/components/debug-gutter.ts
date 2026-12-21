import { RangeSet, StateEffect, StateField, type EditorState, type Extension } from '@codemirror/state';
import { Decoration, EditorView, GutterMarker, gutter, keymap, type DecorationSet } from '@codemirror/view';

/** Puntos de parada en el margen del editor y línea donde está detenido el programa. */

const setLines = StateEffect.define<readonly number[]>();
const setCurrent = StateEffect.define<number | null>();

class BreakpointMarker extends GutterMarker {
  override toDOM(): Node {
    const dot = document.createElement('span');
    dot.className = 'elab-breakpoint';
    return dot;
  }
}
const marker = new BreakpointMarker();

const breakpoints = StateField.define<RangeSet<GutterMarker>>({
  create: () => RangeSet.empty,
  update(current, tr) {
    // Al escribir, cada punto de parada se mueve con su línea.
    let set = current.map(tr.changes);
    for (const e of tr.effects) {
      if (!e.is(setLines)) continue;
      const lines = [...new Set(e.value)].filter((l) => l >= 1 && l <= tr.state.doc.lines).sort((a, b) => a - b);
      set = RangeSet.of(lines.map((l) => marker.range(tr.state.doc.line(l).from)));
    }
    return set;
  },
});

const currentLine = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(current, tr) {
    let set = current.map(tr.changes);
    for (const e of tr.effects) {
      if (!e.is(setCurrent)) continue;
      const line = e.value;
      set = line === null || line < 1 || line > tr.state.doc.lines ? Decoration.none : Decoration.set([Decoration.line({ class: 'elab-current-line' }).range(tr.state.doc.line(line).from)]);
    }
    return set;
  },
  provide: (f) => EditorView.decorations.from(f),
});

function breakpointLines(state: EditorState): readonly number[] {
  const lines = new Set<number>();
  for (const cursor = state.field(breakpoints).iter(); cursor.value; cursor.next()) lines.add(state.doc.lineAt(cursor.from).number);
  return [...lines];
}

function toggle(view: EditorView, position: number): boolean {
  const line = view.state.doc.lineAt(position).number;
  const lines = breakpointLines(view.state);
  view.dispatch({ effects: setLines.of(lines.includes(line) ? lines.filter((l) => l !== line) : [...lines, line]) });
  return true;
}

const theme = EditorView.theme({
  '.elab-breakpoints': { width: '16px', cursor: 'pointer' },
  '.elab-breakpoints .cm-gutterElement': { display: 'flex', alignItems: 'center', justifyContent: 'center' },
  '.elab-breakpoints .cm-gutterElement:hover': { backgroundColor: '#fee2e2' },
  '.elab-breakpoint': { width: '10px', height: '10px', borderRadius: '50%', backgroundColor: '#dc2626' },
  '.elab-current-line': { backgroundColor: '#fde68a !important' },
});

/** `onChange` recibe las líneas con punto de parada cada vez que cambian (clic, F9 o edición). */
export function debugGutter(onChange: (lines: readonly number[]) => void): Extension {
  return [
    breakpoints,
    currentLine,
    gutter({
      class: 'elab-breakpoints',
      markers: (view) => view.state.field(breakpoints),
      // Da al margen su ancho aunque no haya ningún punto.
      initialSpacer: () => marker,
      domEventHandlers: { mousedown: (view, line) => toggle(view, line.from) },
    }),
    keymap.of([{ key: 'F9', run: (view) => toggle(view, view.state.selection.main.head) }]),
    EditorView.updateListener.of((u) => {
      const lines = breakpointLines(u.state);
      if (lines.join() !== breakpointLines(u.startState).join()) onChange(lines);
    }),
    theme,
  ];
}

/** Lleva al editor los puntos de parada guardados fuera de él. */
export function showBreakpoints(view: EditorView, lines: readonly number[]): void {
  const sorted = [...lines].sort((a, b) => a - b);
  if (sorted.join() !== breakpointLines(view.state).join()) view.dispatch({ effects: setLines.of(sorted) });
}

/** Resalta la línea donde está detenido el programa y la deja a la vista. */
export function showCurrentLine(view: EditorView, line: number | null): void {
  const { doc } = view.state;
  const effects: StateEffect<unknown>[] = [setCurrent.of(line)];
  if (line !== null && line >= 1 && line <= doc.lines) effects.push(EditorView.scrollIntoView(doc.line(line).from, { y: 'nearest', yMargin: 24 }));
  view.dispatch({ effects });
}
