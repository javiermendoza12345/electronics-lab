import { Monitor, Moon, Sun } from 'lucide-react';
import { nextPreference, setThemePreference, useThemePreference, type ThemePreference } from '../app/theme';
import { t } from '../app/i18n';

const LABELS: Record<ThemePreference, string> = {
  light: t('Tema claro'),
  dark: t('Tema oscuro'),
  system: t('Tema del sistema'),
};

const ICONS = { light: Sun, dark: Moon, system: Monitor } as const;

/** Botón de tema: claro → oscuro → sistema. El título dice el actual y el siguiente. */
export function ThemeToggle() {
  const preference = useThemePreference();
  const next = nextPreference(preference);
  const Icon = ICONS[preference];
  const label = t('{0} (cambiar a {1})', { 0: LABELS[preference], 1: LABELS[next].toLowerCase() });
  return (
    <button type="button" title={label} aria-label={label} onClick={() => setThemePreference(next)} className="tool-btn">
      <Icon size={18} />
    </button>
  );
}
