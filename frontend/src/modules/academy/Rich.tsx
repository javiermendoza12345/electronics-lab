import type { ReactNode } from 'react';

/**
 * Markdown reducido de los textos de la Academia: **negrita**, *cursiva* y `código`.
 * Se traduce a elementos de React (nunca a HTML), así que no hay nada que sanear.
 */
export function renderInline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g;
  let last = 0;
  let key = 0;
  for (const m of text.matchAll(re)) {
    const index = m.index;
    if (index > last) out.push(text.slice(last, index));
    const token = m[0];
    if (token.startsWith('**')) out.push(<strong key={key++}>{token.slice(2, -2)}</strong>);
    else if (token.startsWith('`')) out.push(<code key={key++} className="rounded bg-slate-100 px-1 font-mono text-[0.9em]">{token.slice(1, -1)}</code>);
    else out.push(<em key={key++}>{token.slice(1, -1)}</em>);
    last = index + token.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Rich({ text }: { readonly text: string }) {
  return <>{renderInline(text)}</>;
}
