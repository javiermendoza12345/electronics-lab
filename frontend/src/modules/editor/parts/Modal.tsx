import { X } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { t } from '../../../app/i18n';

/** Ventana modal sencilla: Esc o la X la cierran. */
export function Modal({ title, onClose, children, footer, wide = false }: { readonly title: string; readonly onClose: () => void; readonly children: ReactNode; readonly footer?: ReactNode; readonly wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
      <dialog open aria-modal="true" aria-label={title} className={`card relative m-0 flex max-h-[92vh] w-full animate-pop-in flex-col overflow-hidden p-0 text-inherit shadow-pop ${wide ? 'max-w-5xl' : 'max-w-2xl'}`}>
        <header className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5">
          <h2 className="text-sm font-semibold text-slate-800">{title}</h2>
          <button type="button" className="tool-btn p-1" aria-label={t('Cerrar ventana')} title={t('Cerrar (Esc)')} onClick={onClose}>
            <X size={16} />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto p-4 text-sm">{children}</div>
        {footer ? <footer className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-4 py-2.5">{footer}</footer> : null}
      </dialog>
    </div>
  );
}
