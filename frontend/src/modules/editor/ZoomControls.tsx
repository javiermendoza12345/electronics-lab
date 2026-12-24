import { Focus, Maximize, ZoomIn, ZoomOut } from 'lucide-react';
import { resolveType } from '../../app/catalog';
import { t } from '../../app/i18n';
import { toggleFocusMode, usePanelLayout } from '../../app/panel-layout';
import { circuitBounds } from '../../stores/circuit/geometry';
import { fitViewport } from '../../stores/editor-store';
import { GRID_PX, ZOOM_STEP, zoomBy } from './CircuitCanvas';
import { useEditorStore } from './editor-context';
import { ToolButton } from './Toolbar';

/** Zoom, encuadre y modo foco, sobre la esquina del lienzo: junto a lo que cambian y sin gastar barra. */
export function ZoomControls() {
  const store = useEditorStore();
  const panels = usePanelLayout();
  const focused = panels.library && panels.simulation && panels.sidebar;
  const fit = () => {
    const st = store.getState();
    st.setViewport(fitViewport(st.history.present, st.viewSize, GRID_PX, (c) => circuitBounds(c, resolveType)));
  };
  return (
    <div className="flex items-center rounded-lg border border-slate-200 bg-surface/90 p-0.5 shadow-panel backdrop-blur">
      <ToolButton label={t('Alejar (−)')} onClick={() => zoomBy(store, 1 / ZOOM_STEP)}>
        <ZoomOut size={16} />
      </ToolButton>
      <ToolButton label={t('Acercar (+)')} onClick={() => zoomBy(store, ZOOM_STEP)}>
        <ZoomIn size={16} />
      </ToolButton>
      <ToolButton label={t('Encuadrar todo')} onClick={fit}>
        <Maximize size={16} />
      </ToolButton>
      <ToolButton label={t('Modo foco: ocultar paneles (Ctrl+Mayús+F)')} active={focused} onClick={toggleFocusMode}>
        <Focus size={16} />
      </ToolButton>
    </div>
  );
}
