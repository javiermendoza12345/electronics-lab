import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { LONG_LINK } from '../../app/share';
import { t } from '../../app/i18n';

/** Enlace generado listo para copiar, con aviso si es demasiado largo para algunos programas. */
export function LinkBox({ url, label }: { readonly url: string; readonly label: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="space-y-1">
      <div className="flex gap-2">
        <input readOnly value={url} aria-label={label} onFocus={(e) => e.currentTarget.select()} className="min-w-0 flex-1 rounded border border-slate-300 bg-surface px-2 py-1 font-mono text-xs text-slate-800" />
        <button type="button" onClick={() => void copy()} className="btn-secondary shrink-0">
          {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? t('Copiado') : t('Copiar enlace')}
        </button>
      </div>
      <p className="text-xs text-slate-500">
        {url.length > LONG_LINK
          ? t('El enlace es largo ({0} caracteres): algunos programas de correo o chat lo cortan. Si pasa, envíalo como texto en un documento.', { 0: url.length.toLocaleString('es') })
          : t('Todo va dentro del enlace: no se sube nada a ningún servidor.')}
      </p>
    </div>
  );
}
