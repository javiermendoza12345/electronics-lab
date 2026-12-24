import type { BoardSpec } from '@elab/arduino';
import * as Blockly from 'blockly/core';
import * as en from 'blockly/msg/en';
import * as es from 'blockly/msg/es';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { lang } from '../app/i18n';
import { useTheme } from '../app/theme';
import { MEDIA, RENDERER, installStyles } from '../blocks/csp-styles';
import { defineBlocks, setBoard } from '../blocks/definitions';
import { LOOP_BLOCK, SETUP_BLOCK, type WorkspaceState } from '../blocks/state';
import { blocklyTheme } from '../blocks/themes';
import { registerCategories, toolboxFor } from '../blocks/toolbox';

export interface BlocksEditorProps {
  readonly value: WorkspaceState;
  readonly onChange: (value: WorkspaceState) => void;
  readonly board: BoardSpec;
  readonly label: string;
}

let ready = false;
function prepare(): void {
  if (ready) return;
  ready = true;
  const texts = { ...(lang === 'en' ? en : es) } as unknown as Record<string, string>;
  // Sin enlaces de ayuda a páginas externas ni el comentario «Describe esta función…», que
  // acabaría en el código.
  for (const key of Object.keys(texts)) if (/_HELPURL$|^PROCEDURES_DEF\w*_COMMENT$/.test(key)) texts[key] = '';
  Blockly.setLocale(texts);
  defineBlocks();
  installStyles();
}

/** Carga un programa sin que cuente como un cambio hecho por el usuario. */
function load(workspace: Blockly.WorkspaceSvg, value: WorkspaceState): void {
  Blockly.Events.disable();
  try {
    workspace.cancelCurrentGesture();
    workspace.getToolbox()?.clearSelection();
    Blockly.serialization.workspaces.load(value as Record<string, unknown>, workspace);
  } finally {
    Blockly.Events.enable();
  }
  workspace.clearUndo();
}

const save = (workspace: Blockly.Workspace): WorkspaceState => Blockly.serialization.workspaces.save(workspace) as WorkspaceState;

/** Área para programar arrastrando bloques (Blockly, con el aspecto de Scratch). */
export function BlocksEditor({ value, onChange, board, label }: BlocksEditorProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const workspaceRef = useRef<Blockly.WorkspaceSvg | null>(null);
  const onChangeRef = useRef(onChange);
  const valueRef = useRef(value);
  /** Último programa que se cargó o se guardó: distingue lo que llega de fuera de lo propio. */
  const seenRef = useRef('');
  const theme = useTheme();
  const themeRef = useRef(theme);
  useLayoutEffect(() => {
    onChangeRef.current = onChange;
    valueRef.current = value;
    themeRef.current = theme;
  }, [onChange, value, theme]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    prepare();
    const workspace = Blockly.inject(host, {
      css: false,
      media: MEDIA,
      renderer: RENDERER,
      theme: blocklyTheme(themeRef.current),
      toolbox: toolboxFor(board),
      sounds: false,
      trashcan: true,
      maxInstances: { [SETUP_BLOCK]: 1, [LOOP_BLOCK]: 1 },
      grid: { spacing: 24, length: 2, colour: '#94a3b8', snap: false },
      move: { drag: true, wheel: true, scrollbars: true },
      zoom: { controls: true, wheel: true, pinch: true, startScale: 0.7, minScale: 0.35, maxScale: 1.6 },
    });
    workspaceRef.current = workspace;
    setBoard(workspace, board);
    registerCategories(workspace);
    seenRef.current = JSON.stringify(valueRef.current);
    load(workspace, valueRef.current);
    let saved = JSON.stringify(save(workspace));

    // Un solo gesto produce varios eventos: se guarda una vez, cuando han pasado todos.
    let pending = 0;
    const flush = () => {
      cancelAnimationFrame(pending);
      pending = 0;
      const state = save(workspace);
      const text = JSON.stringify(state);
      if (text === saved) return;
      saved = text;
      seenRef.current = text;
      onChangeRef.current(state);
    };
    workspace.addChangeListener(Blockly.Events.disableOrphans);
    workspace.addChangeListener((e) => {
      if (e.isUiEvent || workspace.isDragging()) return;
      if (pending === 0) pending = requestAnimationFrame(flush);
    });

    const resize = new ResizeObserver(() => {
      if (host.clientWidth > 0) Blockly.svgResize(workspace);
    });
    resize.observe(host);
    return () => {
      resize.disconnect();
      if (pending !== 0) flush();
      workspace.dispose();
      workspaceRef.current = null;
    };
  }, [board]);

  // Otro ejemplo, o un cambio de la persona con la que se edita a la vez.
  useEffect(() => {
    const workspace = workspaceRef.current;
    const text = JSON.stringify(value);
    if (!workspace || text === seenRef.current) return;
    seenRef.current = text;
    load(workspace, value);
  }, [value]);

  useEffect(() => {
    workspaceRef.current?.setTheme(blocklyTheme(theme));
  }, [theme]);

  return <section ref={hostRef} aria-label={label} className="blocks-editor relative isolate h-full min-h-0 overflow-hidden rounded-md border border-slate-300" data-testid="blocks-editor" />;
}
