import { parseSpiceLibrary, type ImportedModel } from '@elab/analog';
import type { LibraryPart } from '@elab/schema';
import { AlertTriangle, CheckCircle2, FileUp, Loader2, XCircle } from 'lucide-react';
import { useMemo, useState } from 'react';
import { resolveType } from '../../../app/catalog';
import { partFromImport, registerParts } from '../../../app/user-parts';
import { myParts } from '../../../storage';
import { checkPart, type PartCheck } from './check-part';
import { Modal } from './Modal';
import { t } from '../../../app/i18n';

const KIND_LABELS: Readonly<Record<ImportedModel['kind'], string>> = {
  subckt: t('Subcircuito'),
  D: t('Diodo'),
  NPN: t('Transistor NPN'),
  PNP: t('Transistor PNP'),
  NMOS: t('MOSFET canal N'),
  PMOS: t('MOSFET canal P'),
  VDMOS: t('MOSFET de potencia'),
  NJF: t('JFET canal N'),
  PJF: t('JFET canal P'),
};

/** Límite de texto que se lee de un archivo de modelos. */
const MAX_BYTES = 2_000_000;

interface Row {
  readonly model: ImportedModel;
  readonly part: LibraryPart;
  readonly selected: boolean;
  readonly check: PartCheck | 'pending' | null;
}

/**
 * Importar modelos SPICE de fabricante: se pega el texto o se abre el archivo (.lib, .mod,
 * .sub, .cir), se prueba cada pieza en ngspice y las elegidas pasan a «Mi biblioteca».
 */
export function SpiceImportDialog({ onClose, onImported }: { readonly onClose: () => void; readonly onImported: (parts: readonly LibraryPart[]) => void }) {
  const [text, setText] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const library = useMemo(() => (text.trim() === '' ? null : parseSpiceLibrary(text)), [text]);

  const load = async (source: string) => {
    setText(source);
    const parsed = parseSpiceLibrary(source);
    const next = parsed.models.slice(0, 100).map((model): Row => ({ model, part: partFromImport(model, resolveType), selected: true, check: 'pending' }));
    setRows(next);
    // Cada pieza se prueba en ngspice; los resultados llegan de uno en uno.
    for (const row of next) {
      const check = await checkPart(row.part);
      setRows((current) => current.map((r) => (r.part.typeId === row.part.typeId ? { ...r, check, selected: r.selected && check.ok } : r)));
    }
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_BYTES) {
      setError(t('El archivo ocupa {0} KB; el máximo es {1} MB.', { 0: Math.round(file.size / 1024), 1: MAX_BYTES / 1_000_000 }));
      return;
    }
    setError(null);
    await load(await file.text());
  };

  const chosen = rows.filter((r) => r.selected);
  const save = async () => {
    setBusy(true);
    try {
      const parts = chosen.map((r) => r.part);
      for (const p of parts) await myParts.save(p);
      registerParts(parts, { replace: true });
      onImported(parts);
      onClose();
    } catch (e) {
      setError(t('No se pudieron guardar: {0}', { 0: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={t('Importar modelos SPICE')}
      onClose={onClose}
      wide
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>
            {t('Cancelar')}
          </button>
          <button type="button" className="btn-primary" disabled={chosen.length === 0 || busy || rows.some((r) => r.check === 'pending')} onClick={() => void save()}>
            {t('Añadir')} {chosen.length === 1 ? t('1 pieza') : t('{0} piezas', { 0: chosen.length })} {t('a mi biblioteca')}
          </button>
        </>
      }
    >
      <p className="mb-3 text-slate-600">
        {t('Pega el texto de una biblioteca de fabricante o abre el archivo (')}<code>.lib</code>, <code>.mod</code>, <code>.sub</code>, <code>.cir</code>{t('). Cada')} <code>.subckt</code> {t('y cada')} <code>.model</code> {t('de diodo, transistor o JFET se convierte en una pieza. Se adaptan las construcciones de PSpice que ngspice no entiende (fuentes POLY, parámetros informativos) y cada pieza se prueba antes de guardarla. Solo se simulan con ngspice.')}
      </p>
      <div className="mb-3 flex items-center gap-2">
        <label className="btn-secondary cursor-pointer">
          <FileUp size={15} /> <span>{t('Abrir archivo…')}</span>
          <input type="file" accept=".lib,.mod,.sub,.cir,.txt,.spi,.sp,.model,.inc" className="sr-only" onChange={(e) => void onFile(e.target.files?.[0])} />
        </label>
        <span className="text-xs text-slate-500">{t('o pega el texto aquí debajo')}</span>
      </div>
      <textarea
        aria-label={t('Texto de la biblioteca SPICE')}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          if (library && rows.length === 0) void load(text);
        }}
        rows={7}
        spellCheck={false}
        placeholder={'.subckt LM741 1 2 3 4 5\n…\n.ends\n.model 1N4148 D(Is=2.52n Rs=.568 N=1.752)'}
        className="w-full rounded-md border border-slate-300 bg-surface p-2 font-mono text-xs text-slate-800"
      />
      <div className="mt-2 flex justify-end">
        <button type="button" className="btn-secondary" disabled={text.trim() === ''} onClick={() => void load(text)}>
          {t('Leer y probar')}
        </button>
      </div>
      {error ? <p className="mt-2 text-red-800">{error}</p> : null}
      {library && rows.length > 0 && library.warnings.length > 0 ? (
        <ul className="mt-3 space-y-1 text-xs text-amber-800">
          {library.warnings.map((w) => (
            <li key={w} className="flex gap-1">
              <AlertTriangle size={13} className="mt-0.5 shrink-0" /> {w}
            </li>
          ))}
        </ul>
      ) : null}
      {rows.length > 0 ? (
        <table className="mt-3 w-full text-left text-xs">
          <thead className="text-slate-500">
            <tr>
              <th className="w-8 py-1" />
              <th className="py-1">{t('Pieza')}</th>
              <th className="py-1">{t('Tipo')}</th>
              <th className="py-1">{t('Puertos')}</th>
              <th className="py-1">{t('Prueba en ngspice')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.part.typeId} className="border-t border-slate-200 align-top">
                <td className="py-1.5">
                  <input
                    type="checkbox"
                    aria-label={t('Importar {0}', { 0: r.model.name })}
                    checked={r.selected}
                    onChange={(e) => setRows((current) => current.map((x) => (x === r ? { ...x, selected: e.target.checked } : x)))}
                  />
                </td>
                <td className="py-1.5">
                  <span className="font-medium text-slate-800">{r.model.name}</span>
                  {r.model.description ? <span className="block text-slate-500">{r.model.description}</span> : null}
                  {r.model.warnings.map((w) => (
                    <span key={w} className="block text-amber-800">
                      {w.replace(/^[^:]+:\s*/, '')}
                    </span>
                  ))}
                </td>
                <td className="py-1.5 text-slate-600">{KIND_LABELS[r.model.kind]}</td>
                <td className="py-1.5 font-mono text-slate-600">{r.model.ports.join(' ')}</td>
                <td className="py-1.5">
                  <CheckCell check={r.check} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </Modal>
  );
}

function CheckCell({ check }: { readonly check: Row['check'] }) {
  if (check === null) return null;
  if (check === 'pending')
    return (
      <span className="flex items-center gap-1 text-slate-500">
        <Loader2 size={13} className="animate-spin" /> {t('Probando…')}
      </span>
    );
  if (check.ok)
    return (
      <span className="flex items-center gap-1 text-emerald-800">
        <CheckCircle2 size={13} /> {t('Funciona')}
      </span>
    );
  return (
    <span className="text-red-800" title={check.detail}>
      <span className="flex items-center gap-1">
        <XCircle size={13} /> {check.message}
      </span>
      {check.detail ? <span className="block max-w-72 truncate font-mono text-[10px]">{check.detail.split('\n')[0]}</span> : null}
    </span>
  );
}
