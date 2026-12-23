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
import { t } from '../../app/i18n';

export interface CommandDeps {
  readonly store: EditorStore;
  readonly simulate: () => void;
  readonly stop: () => void;
  readonly save: () => void;
  readonly exportProject: () => void;
  readonly png: () => void;
  readonly svg: () => void;
  readonly report: () => void;
  readonly pcb: (kind: PcbExport) => void;
  readonly versions: () => void;
  readonly collaborate: () => void;
  readonly publish: () => void;
  /** Abre el tutor; null si no está disponible (examen). */
  readonly tutor: (() => void) | null;
  /** Empieza el recorrido guiado; null si no está disponible (examen). */
  readonly tour: (() => void) | null;
  /** Abre el asistente que arma circuitos; null si no está disponible (examen). */
  readonly assistant: (() => void) | null;
  /** Abre la tabla de verdad que dibuja compuertas; null si no está disponible (examen). */
  readonly truthTable: (() => void) | null;
  readonly viewMode: ViewMode;
  readonly theme: ThemePreference;
}

const THEME_NAMES: Readonly<Record<ThemePreference, string>> = { light: 'claro', dark: 'oscuro', system: t('del sistema') };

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
    cmd('run', t('Iniciar simulación'), d.simulate, { keywords: t('simular ejecutar play correr analizar') }),
    cmd('stop', t('Parar simulación'), d.stop, { keywords: t('detener stop') }),
    ...(d.tutor ? [cmd('tutor', t('Tutor: ¿por qué no funciona?'), d.tutor, { keywords: t('ayuda error fallo explicar diagnostico') })] : []),
    ...(d.tour ? [cmd('tour', t('Recorrido guiado'), d.tour, { keywords: t('ayuda aprender principiante primera vez') })] : []),
    ...(d.assistant ? [cmd('assistant', t('Armar un circuito desde una descripción'), d.assistant, { keywords: t('asistente ia generar crear describir texto') })] : []),
    ...(d.truthTable ? [cmd('truth-table', t('Crear un circuito desde una tabla de verdad'), d.truthTable, { keywords: t('karnaugh simplificar compuertas logica nand nor boole') })] : []),
    cmd('wire', t('Herramienta cable'), () => s.setTool({ kind: 'wire' }), { shortcut: 'W', keywords: t('conectar unir trazar') }),
    cmd('label', t('Herramienta etiqueta de red'), () => s.setTool({ kind: 'label' }), { shortcut: 'L', keywords: t('nombre red net') }),
    cmd('select', t('Herramienta seleccionar'), () => s.setTool({ kind: 'select' }), { shortcut: 'V' }),
    cmd('all', t('Seleccionar todo'), s.selectAll, { shortcut: 'Ctrl+A' }),
    cmd('rotate', t('Girar la selección'), s.rotate, { shortcut: 'R', disabled: none, keywords: 'rotar' }),
    cmd('flip', t('Reflejar la selección'), s.flip, { shortcut: 'F', disabled: none, keywords: t('espejo voltear') }),
    cmd('delete', t('Eliminar la selección'), s.deleteSelection, { shortcut: 'Supr', disabled: none, keywords: t('borrar quitar') }),
    cmd('duplicate', t('Duplicar la selección'), s.duplicate, { shortcut: 'Ctrl+D', disabled: none, keywords: 'clonar' }),
    cmd('copy', t('Copiar'), s.copy, { shortcut: 'Ctrl+C', disabled: none }),
    cmd('paste', t('Pegar'), s.paste, { shortcut: 'Ctrl+V', disabled: s.clipboard === null }),
    cmd('group', t('Agrupar la selección'), s.group, { shortcut: 'Ctrl+G', disabled: none }),
    cmd('ungroup', 'Desagrupar', s.ungroup, { shortcut: t('Ctrl+Mayús+G'), disabled: none }),
    cmd('undo', t('Deshacer'), s.undo, { shortcut: 'Ctrl+Z', disabled: !canUndo(s.history) }),
    cmd('redo', t('Rehacer'), s.redo, { shortcut: 'Ctrl+Y', disabled: !canRedo(s.history) }),
    cmd('fit', t('Encuadrar todo'), () => {
      const st = d.store.getState();
      st.setViewport(fitViewport(st.history.present, st.viewSize, GRID_PX, (c) => circuitBounds(c, resolveType)));
    }, { keywords: t('zoom ajustar ver todo') }),
    cmd('zoom-in', t('Acercar'), () => zoom(1.25), { keywords: 'zoom' }),
    cmd('zoom-out', t('Alejar'), () => zoom(1 / 1.25), { keywords: 'zoom' }),
    d.viewMode === 'realistic'
      ? cmd('view', t('Cambiar a la vista de esquema'), () => setViewMode('schematic'), { keywords: t('simbolos esquematico') })
      : cmd('view', t('Cambiar a la vista realista'), () => setViewMode('realistic'), { keywords: 'piezas reales dibujo' }),
    cmd('theme', t('Cambiar al tema {0}', { 0: THEME_NAMES[nextTheme] }), () => setThemePreference(nextTheme), { keywords: t('oscuro claro modo noche') }),
    cmd('library', t('Mostrar u ocultar la biblioteca de piezas'), () => togglePanelLayout('library'), { shortcut: 'Ctrl+B', keywords: 'panel izquierdo' }),
    cmd('results', t('Mostrar u ocultar los resultados'), () => togglePanelLayout('simulation'), { shortcut: 'Ctrl+J', keywords: 'panel inferior graficas' }),
    cmd('sidebar', t('Mostrar u ocultar propiedades y netlist'), () => togglePanelLayout('sidebar'), { shortcut: 'Ctrl+Alt+B', keywords: 'panel derecho' }),
    cmd('focus', t('Modo foco'), toggleFocusMode, { shortcut: t('Ctrl+Mayús+F'), keywords: t('ocultar paneles pantalla completa') }),
    cmd('save', t('Guardar ahora'), d.save, { shortcut: 'Ctrl+S' }),
    cmd('export', t('Descargar el proyecto (.elab.json)'), d.exportProject, { keywords: t('exportar archivo json') }),
    cmd('versions', t('Versiones del proyecto'), d.versions, { keywords: t('historial comparar restaurar diferencias') }),
    cmd('collab', t('Editar con otra persona'), d.collaborate, { keywords: t('colaborar compartir tiempo real invitar') }),
    cmd('publish', t('Publicar en la galería'), d.publish, { keywords: t('compartir comunidad coleccion') }),
    cmd('png', t('Guardar imagen PNG'), d.png, { keywords: t('exportar captura') }),
    cmd('svg', t('Guardar imagen SVG'), d.svg, { keywords: t('exportar vectorial') }),
    cmd('breadboard', t('Montar en protoboard, cable por cable'), () => d.pcb('breadboard'), { keywords: 'breadboard protoboard montaje guia armar real cables pasos' }),
    cmd('report', t('Informe de práctica (PDF)'), d.report, { keywords: t('reporte mediciones graficas conclusiones imprimir') }),
    cmd('studio', t('Diseñar la placa: dos caras, reglas y materiales'), () => d.pcb('studio'), { keywords: 'pcb drc bom vias plano tierra precios lista doble cara' }),
    cmd('pcb', t('Placa para calcar (PDF)'), () => d.pcb('pdf'), { keywords: 'pcb circuito impreso exportar' }),
    cmd('gerber', t('Archivos Gerber para fabricar la placa'), () => d.pcb('gerber'), { keywords: 'pcb fabricar exportar zip' }),
    cmd('kicad', t('Exportar a KiCad (esquema y placa)'), () => d.pcb('kicad'), { keywords: 'kicad pcb esquema exportar zip' }),
    cmd('3d', t('Vista 3D de la placa'), () => d.pcb('3d'), { keywords: 'pcb tres dimensiones montada' }),
  ];
}
