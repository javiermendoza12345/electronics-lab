import { useEffect } from 'react';
import type { EditorStore } from '../../stores/editor-store';
import { isTyping } from './CircuitCanvas';

/** Atajos de teclado del editor. No actúan mientras se escribe en un campo. */
export function useShortcuts(store: EditorStore, onSave: () => void): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return;
      const s = store.getState();
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      let handled = true;
      if (mod && k === 'z' && !e.shiftKey) s.undo();
      else if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) s.redo();
      else if (mod && k === 'c') s.copy();
      else if (mod && k === 'x') s.cut();
      else if (mod && k === 'v') s.paste();
      else if (mod && k === 'a') s.selectAll();
      else if (mod && k === 'd') s.duplicate();
      else if (mod && k === 'g' && e.shiftKey) s.ungroup();
      else if (mod && k === 'g') s.group();
      else if (mod && k === 's') onSave();
      else if (mod || e.altKey) handled = false;
      else if (k === 'delete' || k === 'backspace') s.deleteSelection();
      else if (k === 'r') s.rotate();
      else if (k === 'f') s.flip();
      else if (k === 'w') s.setTool({ kind: 'wire' });
      else if (k === 'l') s.setTool({ kind: 'label' });
      else if (k === 'v' || k === 's') s.setTool({ kind: 'select' });
      else if (k === 'escape') {
        if (s.draft) s.cancelDraft();
        else if (s.tool.kind !== 'select') s.setTool({ kind: 'select' });
        else s.select(new Set());
      } else handled = false;
      if (handled) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [store, onSave]);
}
