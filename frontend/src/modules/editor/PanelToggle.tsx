import type { ReactNode } from 'react';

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
 * KiCad: un botón para desplegarlo y el nombre en vertical para saber qué hay ahí.
 */
export function CollapsedRail({
  side,
  ariaLabel,
  title,
  label,
  icon,
  onExpand,
}: {
  readonly side: 'left' | 'right';
  readonly ariaLabel: string;
  readonly title: string;
  readonly label: string;
  readonly icon: ReactNode;
  readonly onExpand: () => void;
}) {
  return (
    <aside
      aria-label={ariaLabel}
      className={`flex w-9 shrink-0 flex-col items-center bg-slate-50 ${side === 'left' ? 'border-r' : 'border-l'} border-slate-200`}
    >
      <button
        type="button"
        onClick={onExpand}
        title={title}
        aria-label={title}
        aria-expanded={false}
        className="flex h-full w-full flex-col items-center gap-3 py-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
      >
        {icon}
        <span aria-hidden="true" className="text-[11px] font-semibold tracking-wider uppercase [writing-mode:vertical-rl]">
          {label}
        </span>
      </button>
    </aside>
  );
}
