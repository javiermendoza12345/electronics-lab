import { resolveType } from '../../app/catalog';
import { toggleFocusMode, togglePanelLayout } from '../../app/panel-layout';
import { nextPreference, setThemePreference, type ThemePreference } from '../../app/theme';
import { setViewMode, type ViewMode } from '../../app/view-mode';
import { circuitBounds } from '../../stores/circuit/geometry';
import { canRedo, canUndo } from '../../stores/circuit/history';
import { fitViewport, type EditorStore } from '../../stores/editor-store';
import { GRID_PX, clampScale, zoomAround } from './CircuitCanvas';
import type { PaletteItem } from './palette-search';
import type { PcbExport } from './ToolbarMenus';

export interface CommandDeps {
  readonly store: EditorStore;
  readonly simulate: () => void;
  readonly stop: () => void;
  readonly save: () => void;
  readonly exportProject: () => void;
  readonly png: () => void;
  readonly svg: () => void;
  readonly pcb: (kind: PcbExport) => void;
  readonly viewMode: ViewMode;
  readonly theme: ThemePreference;
}

const THEME_NAMES: Readonly<Record<ThemePreference, string>> = { light: 'claro', dark: 'oscuro', system: 'del sistema' };

/** Comandos del editor que ofrece la paleta (Ctrl+K), con su atajo cuando lo tienen. */
export function editorCommands(d: CommandDeps): PaletteItem[] {
  const s = d.store.getState();
  const none = s.selection.size === 0;
  const zoom = (factor: number) => {
    const { viewport, viewSize } = d.store.getState();
    s.setViewport(zoomAround(viewport, { x: viewSize.width / 2, y: viewSize.height / 2 }, clampScale(viewport.scale * factor)));
  };
  const cmd = (id: string, title: string, run: () => void, extra: Partial<PaletteItem> = {}): PaletteItem => ({ id: `k:${id}`, group: 'command', title, run, ...extra });
  const nextTheme = nextPreference(d.theme);
  return [
    cmd('run', 'Iniciar simulación', d.simulate, { keywords: 'simular ejecutar play correr analizar' }),
    cmd('stop', 'Parar simulación', d.stop, { keywords: 'detener stop' }),
    cmd('wire', 'Herramienta cable', () => s.setTool({ kind: 'wire' }), { shortcut: 'W', keywords: 'conectar unir trazar' }),
    cmd('label', 'Herramienta etiqueta de red', () => s.setTool({ kind: 'label' }), { shortcut: 'L', keywords: 'nombre red net' }),
    cmd('select', 'Herramienta seleccionar', () => s.setTool({ kind: 'select' }), { shortcut: 'V' }),
    cmd('all', 'Seleccionar todo', s.selectAll, { shortcut: 'Ctrl+A' }),
    cmd('rotate', 'Girar la selección', s.rotate, { shortcut: 'R', disabled: none, keywords: 'rotar' }),
    cmd('flip', 'Reflejar la selección', s.flip, { shortcut: 'F', disabled: none, keywords: 'espejo voltear' }),
    cmd('delete', 'Eliminar la selección', s.deleteSelection, { shortcut: 'Supr', disabled: none, keywords: 'borrar quitar' }),
    cmd('duplicate', 'Duplicar la selección', s.duplicate, { shortcut: 'Ctrl+D', disabled: none, keywords: 'clonar' }),
    cmd('copy', 'Copiar', s.copy, { shortcut: 'Ctrl+C', disabled: none }),
    cmd('paste', 'Pegar', s.paste, { shortcut: 'Ctrl+V', disabled: s.clipboard === null }),
    cmd('group', 'Agrupar la selección', s.group, { shortcut: 'Ctrl+G', disabled: none }),
    cmd('ungroup', 'Desagrupar', s.ungroup, { shortcut: 'Ctrl+Mayús+G', disabled: none }),
    cmd('undo', 'Deshacer', s.undo, { shortcut: 'Ctrl+Z', disabled: !canUndo(s.history) }),
    cmd('redo', 'Rehacer', s.redo, { shortcut: 'Ctrl+Y', disabled: !canRedo(s.history) }),
    cmd('fit', 'Encuadrar todo', () => {
      const st = d.store.getState();
      st.setViewport(fitViewport(st.history.present, st.viewSize, GRID_PX, (c) => circuitBounds(c, resolveType)));
    }, { keywords: 'zoom ajustar ver todo' }),
    cmd('zoom-in', 'Acercar', () => zoom(1.25), { keywords: 'zoom' }),
    cmd('zoom-out', 'Alejar', () => zoom(1 / 1.25), { keywords: 'zoom' }),
    d.viewMode === 'realistic'
      ? cmd('view', 'Cambiar a la vista de esquema', () => setViewMode('schematic'), { keywords: 'simbolos esquematico' })
      : cmd('view', 'Cambiar a la vista realista', () => setViewMode('realistic'), { keywords: 'piezas reales dibujo' }),
    cmd('theme', `Cambiar al tema ${THEME_NAMES[nextTheme]}`, () => setThemePreference(nextTheme), { keywords: 'oscuro claro modo noche' }),
    cmd('library', 'Mostrar u ocultar la biblioteca de piezas', () => togglePanelLayout('library'), { shortcut: 'Ctrl+B', keywords: 'panel izquierdo' }),
    cmd('results', 'Mostrar u ocultar los resultados', () => togglePanelLayout('simulation'), { shortcut: 'Ctrl+J', keywords: 'panel inferior graficas' }),
    cmd('sidebar', 'Mostrar u ocultar propiedades y netlist', () => togglePanelLayout('sidebar'), { shortcut: 'Ctrl+Alt+B', keywords: 'panel derecho' }),
    cmd('focus', 'Modo foco', toggleFocusMode, { shortcut: 'Ctrl+Mayús+F', keywords: 'ocultar paneles pantalla completa' }),
    cmd('save', 'Guardar ahora', d.save, { shortcut: 'Ctrl+S' }),
    cmd('export', 'Descargar el proyecto (.elab.json)', d.exportProject, { keywords: 'exportar archivo json' }),
    cmd('png', 'Guardar imagen PNG', d.png, { keywords: 'exportar captura' }),
    cmd('svg', 'Guardar imagen SVG', d.svg, { keywords: 'exportar vectorial' }),
    cmd('pcb', 'Placa para calcar (PDF)', () => d.pcb('pdf'), { keywords: 'pcb circuito impreso exportar' }),
    cmd('gerber', 'Archivos Gerber para fabricar la placa', () => d.pcb('gerber'), { keywords: 'pcb fabricar exportar zip' }),
    cmd('3d', 'Vista 3D de la placa', () => d.pcb('3d'), { keywords: 'pcb tres dimensiones montada' }),
  ];
}
