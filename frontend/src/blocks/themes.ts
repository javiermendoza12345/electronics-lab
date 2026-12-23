import * as Blockly from 'blockly/core';
import type { Theme } from '../app/theme';

/** Un color por familia, con contraste suficiente para el texto blanco de los bloques. */
const FAMILIES: Readonly<Record<string, readonly [primary: string, secondary: string, tertiary: string]>> = {
  event: ['#a16207', '#854d0e', '#713f12'],
  pin: ['#2563eb', '#1d4ed8', '#1e40af'],
  loop: ['#c2410c', '#9a3412', '#7c2d12'],
  sensor: ['#0e7490', '#155e75', '#164e63'],
  actuator: ['#be185d', '#9d174d', '#831843'],
  display: ['#7e22ce', '#6b21a8', '#581c87'],
  serial: ['#475569', '#334155', '#1e293b'],
  math: ['#15803d', '#166534', '#14532d'],
  logic: ['#15803d', '#166534', '#14532d'],
  text: ['#475569', '#334155', '#1e293b'],
  variable: ['#b45309', '#92400e', '#78350f'],
  procedure: ['#dc2626', '#b91c1c', '#991b1b'],
};

const blockStyles = Object.fromEntries(
  Object.entries(FAMILIES).map(([name, [colourPrimary, colourSecondary, colourTertiary]]) => [`${name}_blocks`, { colourPrimary, colourSecondary, colourTertiary, hat: name === 'event' ? 'cap' : '' }]),
);
const categoryStyles = Object.fromEntries(Object.entries(FAMILIES).map(([name, [colour]]) => [`${name}_category`, { colour }]));

const define = (name: string, componentStyles: Blockly.Theme.ComponentStyle): Blockly.Theme => Blockly.Theme.defineTheme(name, { name, base: Blockly.Themes.Zelos, blockStyles, categoryStyles, componentStyles });

const THEMES: Readonly<Record<Theme, () => Blockly.Theme>> = {
  light: () =>
    define('elab-light', {
      workspaceBackgroundColour: '#ffffff',
      toolboxBackgroundColour: '#f8fafc',
      toolboxForegroundColour: '#1e293b',
      flyoutBackgroundColour: '#f1f5f9',
      flyoutForegroundColour: '#334155',
      flyoutOpacity: 0.97,
      scrollbarColour: '#94a3b8',
      scrollbarOpacity: 0.5,
    }),
  dark: () =>
    define('elab-dark', {
      workspaceBackgroundColour: '#0f172a',
      toolboxBackgroundColour: '#1e293b',
      toolboxForegroundColour: '#e2e8f0',
      flyoutBackgroundColour: '#1e293b',
      flyoutForegroundColour: '#cbd5e1',
      flyoutOpacity: 0.97,
      scrollbarColour: '#64748b',
      scrollbarOpacity: 0.6,
      insertionMarkerColour: '#ffffff',
      insertionMarkerOpacity: 0.3,
    }),
};

const made = new Map<Theme, Blockly.Theme>();

export function blocklyTheme(theme: Theme): Blockly.Theme {
  let t = made.get(theme);
  if (!t) made.set(theme, (t = THEMES[theme]()));
  return t;
}
