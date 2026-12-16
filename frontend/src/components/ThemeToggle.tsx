import { Monitor, Moon, Sun } from 'lucide-react';
import { nextPreference, setThemePreference, useThemePreference, type ThemePreference } from '../app/theme';

const LABELS: Record<ThemePreference, string> = {
  light: 'Tema claro',
  dark: 'Tema oscuro',
  system: 'Tema del sistema',
};

const ICONS = { light: Sun, dark: Moon, system: Monitor } as const;

/** Botón de tema: claro → oscuro → sistema. El título dice el actual y el siguiente. */
export function ThemeToggle() {
  const preference = useThemePreference();
  const next = nextPreference(preference);
  const Icon = ICONS[preference];
  const label = `${LABELS[preference]} (cambiar a ${LABELS[next].toLowerCase()})`;
  return (
    <button type="button" title={label} aria-label={label} onClick={() => setThemePreference(next)} className="tool-btn">
      <Icon size={18} />
    </button>
  );
}
