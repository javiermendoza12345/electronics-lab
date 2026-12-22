import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { closeFlyout, openFlyout, useFlyout, type FlyoutId } from '../../app/panel-layout';
import { PANEL_LIMITS, clampPanelSize, setPanelSize, type SizedPanel } from '../../app/panel-sizes';
import { t } from '../../app/i18n';
import { isTyping } from './CircuitCanvas';

/** Botón pequeño para contraer o desplegar un panel; anuncia su estado con aria-expanded. */
export function PanelButton({
  label,
  expanded,
  controls,
  onClick,
  children,
}: {
  readonly label: string;
  readonly expanded: boolean;
  readonly controls?: string;
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  return (
    <button type="button" title={label} aria-label={label} aria-expanded={expanded} aria-controls={controls} onClick={onClick} className="tool-btn p-1">
      {children}
    </button>
  );
}

/**
 * Tira estrecha que queda en lugar de un panel lateral contraído, como en VS Code o
 * KiCad: al pulsarla el panel se abre encima del lienzo, sin quitarle sitio.
 */
export function CollapsedRail({ panel, name, title, label, icon }: { readonly panel: FlyoutId; readonly name: string; readonly title: string; readonly label: string; readonly icon: ReactNode }) {
  const open = useFlyout() === panel;
  return (
    <div className={`flex w-8 shrink-0 bg-slate-50 ${panel === 'library' ? 'border-r' : 'border-l'} border-slate-200`}>
      <button
        type="button"
        data-rail
        onClick={() => (open ? closeFlyout() : openFlyout(panel))}
        title={title}
        aria-label={name}
        aria-expanded={open}
        className={`flex h-full w-full flex-col items-center gap-3 py-2 hover:bg-slate-100 hover:text-slate-800 ${open ? 'bg-slate-100 text-slate-800' : 'text-slate-500'}`}
      >
        {icon}
        <span aria-hidden="true" className="text-[11px] font-semibold tracking-wider uppercase [writing-mode:vertical-rl]">
          {label}
        </span>
      </button>
    </div>
  );
}

/**
 * Panel lateral abierto encima del lienzo. El izquierdo se cierra al pulsar fuera; el
 * derecho sigue abierto, porque enseña lo que se va seleccionando en el circuito. Esc cierra los dos.
 */
export function FloatingPanel({ side, children }: { readonly side: 'left' | 'right'; readonly children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const target = e.target as Element;
      if (side === 'left' && !root.current?.contains(target) && !target.closest('[data-rail]')) closeFlyout();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || root.current?.querySelector('dialog')) return;
      // En un campo de propiedades, Esc descarta lo escrito.
      if (side === 'right' && isTyping(e.target)) return;
      closeFlyout();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [side]);
  return (
    <div ref={root} className={`absolute inset-y-0 z-20 animate-fade-in shadow-pop ${side === 'left' ? 'left-8' : 'right-8'}`}>
      {children}
    </div>
  );
}

/** Hacia dónde crece cada panel al arrastrar su borde. */
const GROWS: Readonly<Record<SizedPanel, { readonly axis: 'x' | 'y'; readonly sign: 1 | -1; readonly place: string }>> = {
  library: { axis: 'x', sign: 1, place: 'inset-y-0 -right-1 w-2 cursor-col-resize' },
  sidebar: { axis: 'x', sign: -1, place: 'inset-y-0 -left-1 w-2 cursor-col-resize' },
  simulation: { axis: 'y', sign: -1, place: 'inset-x-0 -top-1 h-2 cursor-row-resize' },
};

/** Borde de un panel que se arrastra para cambiar su tamaño; con flechas también, y doble clic lo devuelve al automático. */
export function PanelResizer({ panel, label }: { readonly panel: SizedPanel; readonly label: string }) {
  const { axis, sign, place } = GROWS[panel];
  const start = useRef<{ readonly pointer: number; readonly size: number } | null>(null);
  const current = (el: HTMLElement): number => {
    const box = el.parentElement?.getBoundingClientRect();
    return (axis === 'x' ? box?.width : box?.height) ?? PANEL_LIMITS[panel].min;
  };
  const at = (e: ReactPointerEvent): number => (axis === 'x' ? e.clientX : e.clientY);
  const resize = (size: number) => setPanelSize(panel, clampPanelSize(panel, size, axis === 'x' ? window.innerWidth : window.innerHeight));
  const onKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    const steps: Partial<Record<string, number>> = axis === 'x' ? { ArrowRight: 16, ArrowLeft: -16 } : { ArrowDown: 16, ArrowUp: -16 };
    const step = steps[e.key];
    if (step === undefined) return;
    e.preventDefault();
    resize(current(e.currentTarget) + step * sign);
  };
  return (
    <button
      type="button"
      aria-label={label}
      title={t('Arrastra para cambiar el tamaño; doble clic para el automático')}
      // Al ensancharse, el panel deja una pieza arrastrable bajo el punto pulsado y el navegador la arrastraría.
      onMouseDown={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { pointer: at(e), size: current(e.currentTarget) };
      }}
      onPointerMove={(e) => {
        if (start.current) resize(start.current.size + (at(e) - start.current.pointer) * sign);
      }}
      onPointerUp={() => {
        start.current = null;
      }}
      onPointerCancel={() => {
        start.current = null;
      }}
      onDoubleClick={() => setPanelSize(panel, null)}
      onKeyDown={onKeyDown}
      className={`absolute z-10 touch-none hover:bg-blue-500/40 focus-visible:bg-blue-500/40 active:bg-blue-500/60 ${place}`}
    />
  );
}
