/** Logotipo: un osciloscopio estilizado. SVG con atributos, sin estilos en línea. */
export function BrandMark({ size = 28 }: { readonly size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className="shrink-0">
      <rect x="1" y="1" width="30" height="30" rx="8" className="fill-blue-600" />
      <path d="M5 17h4l2.5-7 4 13 3.5-10 2 4H27" fill="none" stroke="white" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
