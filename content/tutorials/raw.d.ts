// Vite y Vitest importan el texto de un archivo con el sufijo ?raw.
declare module '*?raw' {
  const text: string;
  export default text;
}
