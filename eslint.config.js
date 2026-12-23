// @ts-check
import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const UI_LIBS = ['react', 'react-dom', 'react/*', 'konva', 'react-konva', '@xyflow/*', 'monaco-editor', '@monaco-editor/*', 'blockly', 'blockly/*'];

export default tseslint.config(
  { ignores: ['**/dist/**', '**/node_modules/**', 'frontend/public/engines/**', 'engines-build/*/work/**', 'engines-build/*/out/**', 'engines-build/micropython/{src,build}/**', 'coverage/**', 'desktop/src-tauri/target/**', 'desktop/src-tauri/gen/**'] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    rules: {
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['**/*.test.ts'],
    rules: { '@typescript-eslint/no-non-null-assertion': 'off' },
  },
  {
    files: ['frontend/src/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
  // Límites de arquitectura (ver docs/architecture/adr/0003-limites-de-modulos.md).
  {
    files: ['packages/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [{ group: UI_LIBS, message: 'Los paquetes del núcleo no dependen de la UI.' }, { group: ['**/frontend/**'], message: 'Los paquetes no importan de la aplicación.' }] },
      ],
    },
  },
  {
    files: ['frontend/src/simulation/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [{ group: UI_LIBS, message: 'La simulación corre en Workers y no depende de la UI.' }, { group: ['**/modules/**', '**/stores/**'], message: 'La simulación no conoce la capa de presentación.' }] },
      ],
    },
  },
  {
    files: ['frontend/src/{app,modules,components,layouts,stores,hooks}/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [{ group: ['**/simulation/engines/**', '**/simulation/workers/**'], message: 'La UI usa los motores solo a través de simulation/core y sus descriptores.' }] },
      ],
    },
  },
);
