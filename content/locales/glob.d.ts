// Vite y Vitest resuelven import.meta.glob al compilar; aquí solo se declara la forma que se usa.
interface ImportMeta {
  glob<T>(pattern: string, options: { readonly eager: true; readonly import: 'default' }): Record<string, T>;
}
