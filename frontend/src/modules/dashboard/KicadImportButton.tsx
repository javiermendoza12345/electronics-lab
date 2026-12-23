import { CircuitBoard } from 'lucide-react';
import { useRef, useState } from 'react';
import { resolveType } from '../../app/catalog';
import { t } from '../../app/i18n';
import { projects } from '../../storage';

interface Result {
  readonly kind: 'ok' | 'error';
  readonly lines: readonly string[];
}

/** Importa un proyecto de KiCad, con su placa: el ZIP de su carpeta o sus `.kicad_sch` y `.kicad_pcb`. */
export function KicadImportButton({ onResult }: { readonly onResult: (r: Result) => Promise<void> }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const read = async (files: readonly File[]): Promise<Result> => {
    const names = files.map((f) => f.name).join(', ');
    try {
      const { openKicad } = await import('../editor/kicad/open');
      const outcome = await openKicad(files, resolveType);
      if (!outcome.ok) return { kind: 'error', lines: [t('No se pudo importar "{0}":', { 0: names }), outcome.message] };
      const saved = await projects().createFrom(outcome.project);
      return { kind: 'ok', lines: [t('Importado "{0}".', { 0: saved.name }), ...outcome.warnings] };
    } catch (e) {
      return { kind: 'error', lines: [t('No se pudo importar "{0}":', { 0: names }), e instanceof Error ? e.message : String(e)] };
    }
  };
  const onFiles = async (files: readonly File[]) => {
    setBusy(true);
    const result = await read(files);
    setBusy(false);
    await onResult(result);
  };
  return (
    <div>
      <input
        ref={input}
        type="file"
        multiple
        accept=".kicad_sch,.kicad_pcb,.kicad_pro,.zip,application/zip"
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          if (files.length > 0) void onFiles(files);
        }}
        data-testid="import-kicad-input"
      />
      <button type="button" disabled={busy} onClick={() => input.current?.click()} className="btn-ghost px-2" title={t('El ZIP de la carpeta del proyecto, o a la vez todos sus archivos .kicad_sch y .kicad_pcb')}>
        <CircuitBoard size={16} /> {busy ? t('Importando…') : t('Importar de KiCad')}
      </button>
    </div>
  );
}
