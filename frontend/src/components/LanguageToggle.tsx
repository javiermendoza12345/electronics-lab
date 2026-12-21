import { Languages } from 'lucide-react';
import { lang, setLang } from '../app/i18n';

/**
 * Cambia la interfaz entre español e inglés. La etiqueta va en los dos idiomas para que
 * quien no entienda el actual encuentre el botón.
 */
export function LanguageToggle() {
  const next = lang === 'es' ? 'en' : 'es';
  const label = lang === 'es' ? 'Idioma: español · Switch to English' : 'Language: English · Cambiar a español';
  return (
    <button type="button" title={label} aria-label={label} onClick={() => setLang(next)} className="tool-btn gap-1 text-xs font-semibold">
      <Languages size={16} />
      <span aria-hidden="true">{next.toUpperCase()}</span>
    </button>
  );
}
