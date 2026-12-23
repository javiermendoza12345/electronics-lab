import { AlertTriangle, CheckCircle2, CircleX, Download, ExternalLink, Trash2, Undo2, Upload } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Circuit, ImportedBoard } from '@elab/schema';
import { resolveType } from '../../../app/catalog';
import { t } from '../../../app/i18n';
import { downloadText } from '../../../storage';
import { checkBoard } from '../kicad/board-check';
import { joinBoard, openBoard, type OpenBoard } from '../kicad/board-file';
import { boardLayout } from '../kicad/board-layout';
import { boardFootprints } from '../kicad/board-return';
import { kicadErrorText } from '../kicad/import';
import { readBoardFile } from '../kicad/open';
import { Modal } from '../parts/Modal';
import { bomCsv, bomTotal, buildBom, loadUserPrices, saveUserPrices, unitPrice, type BomLine, type UserPrices } from './bom';
import { fmtMm, runDrc, type DrcIssue, type DrcReport } from './drc';
import { safeName } from './gerber';
import { PITCH_MM, pcbLayout, type PcbLayout } from './layout';
import { SUPPLIERS, type SupplierId } from './prices';
import { PCB_RULES, processLabel, type PcbProcess, type PcbRules } from './rules';
import { PcbPreview, type PreviewLayers } from './PcbPreview';

export type PcbOutput = 'pdf' | 'gerber' | '3d' | 'kicad';

const PROCESSES: readonly PcbProcess[] = ['fab', 'toner', 'marker'];
const STORES = Object.keys(SUPPLIERS) as SupplierId[];
const usd = (v: number): string => `$${v < 0.1 ? v.toFixed(3) : v.toFixed(2)}`;

function DrcList({ report, selected, onSelect }: { readonly report: DrcReport; readonly selected: DrcIssue | null; readonly onSelect: (i: DrcIssue) => void }) {
  const errors = report.issues.filter((i) => i.severity === 'error').length;
  const warnings = report.issues.length - errors;
  return (
    <div className="space-y-2">
      <output className={`flex items-center gap-2 rounded px-2 py-1.5 font-medium ${errors > 0 ? 'bg-red-50 text-red-800' : 'bg-emerald-50 text-emerald-800'}`}>
        {errors > 0 ? <CircleX size={16} /> : <CheckCircle2 size={16} />}
        {errors > 0 ? t('{0} errores y {1} avisos', { 0: errors, 1: warnings }) : t('Sin errores ({0} avisos)', { 0: warnings })}
      </output>
      <ul className="space-y-1">
        {report.issues.map((issue, i) => (
          <li key={`${issue.kind}-${i}`}>
            <button type="button" aria-pressed={issue === selected} onClick={() => onSelect(issue)} className={`flex w-full gap-2 rounded px-2 py-1 text-left text-xs hover:bg-slate-100 ${issue === selected ? 'bg-slate-100' : ''}`}>
              {issue.severity === 'error' ? <CircleX size={14} className="mt-0.5 shrink-0 text-red-600" /> : <AlertTriangle size={14} className="mt-0.5 shrink-0 text-amber-600" />}
              <span>{issue.text}</span>
            </button>
          </li>
        ))}
      </ul>
      {report.minTrace !== undefined && report.amps !== undefined ? (
        <p className="text-xs text-slate-500">{t('Pista más fina: {0} mm, aguanta unos {1} A con cobre de 1 oz. Separación mínima: {2} mm.', { 0: fmtMm(report.minTrace), 1: fmtMm(Math.round(report.amps * 10) / 10), 2: report.minGap === undefined ? '-' : fmtMm(report.minGap) })}</p>
      ) : null}
    </div>
  );
}

function BomRow({ line, own, boards, store, onPrice }: { readonly line: BomLine; readonly own: UserPrices; readonly boards: number; readonly store: SupplierId; readonly onPrice: (key: string, v: number | undefined) => void }) {
  const price = unitPrice(line, own);
  const custom = own[line.key] !== undefined;
  const count = line.refs.length * boards;
  return (
    <tr className="border-t border-slate-200 align-top">
      <td className="py-1.5 pr-2">
        <span className="font-medium text-slate-800">{line.name}</span> {line.value}
        <span className="block text-[11px] text-slate-500">
          {line.refs.join(', ')} · {line.footprint}
        </span>
      </td>
      <td className="py-1.5 pr-2 text-right tabular-nums">{count}</td>
      <td className="py-1.5 pr-2 text-right">
        <input
          key={`${line.key}-${custom}`}
          type="number"
          min="0"
          step="any"
          defaultValue={price ?? ''}
          placeholder="?"
          aria-label={t('Precio unitario de {0}', { 0: line.refs.join(', ') })}
          className="w-20 rounded border border-slate-300 bg-transparent px-1 py-0.5 text-right tabular-nums"
          onBlur={(e) => {
            const v = e.target.value === '' ? undefined : Number(e.target.value);
            // Vacío o negativo: vuelve al precio de referencia.
            if (v === undefined || !(v >= 0)) e.target.value = String(line.price?.usd ?? '');
            if (v !== price) onPrice(line.key, v);
          }}
        />
        <span className="flex items-center justify-end gap-1 text-[11px] text-slate-500">
          {custom ? t('tu precio') : line.price ? `${SUPPLIERS[line.price.supplier].name} ${line.price.sku}` : t('sin precio')}
          {custom ? (
            <button type="button" aria-label={t('Quitar mi precio')} title={t('Quitar mi precio')} onClick={() => onPrice(line.key, undefined)}>
              <Undo2 size={12} />
            </button>
          ) : null}
        </span>
      </td>
      <td className="py-1.5 pr-2 text-right tabular-nums">{price === undefined ? '-' : usd(price * count)}</td>
      <td className="py-1.5 text-right">
        <a href={SUPPLIERS[store].search(line.query)} target="_blank" rel="noopener noreferrer" title={line.query} aria-label={t('Buscar {0} en {1}', { 0: line.refs.join(', '), 1: SUPPLIERS[store].name })} className="inline-block p-1 text-blue-700">
          <ExternalLink size={14} />
        </a>
      </td>
    </tr>
  );
}

function BomTable({ lines, name }: { readonly lines: readonly BomLine[]; readonly name: string }) {
  const [own, setOwn] = useState<UserPrices>(loadUserPrices);
  const [boards, setBoards] = useState(1);
  const [store, setStore] = useState<SupplierId>('mouser');
  const total = bomTotal(lines, own, boards);
  const setPrice = (key: string, v: number | undefined) => {
    const rest = Object.fromEntries(Object.entries(own).filter(([k]) => k !== key));
    const next = v !== undefined && v >= 0 ? { ...rest, [key]: v } : rest;
    setOwn(next);
    saveUserPrices(next);
  };
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <label className="flex items-center gap-1">
          {t('Placas')}
          <input type="number" min="1" max="1000" value={boards} onChange={(e) => setBoards(Math.min(1000, Math.max(1, Math.round(Number(e.target.value)) || 1)))} className="w-16 rounded border border-slate-300 bg-transparent px-1 py-0.5" />
        </label>
        <label className="flex items-center gap-1">
          {t('Buscar en')}
          <select value={store} onChange={(e) => setStore(e.target.value as SupplierId)} className="rounded border border-slate-300 bg-transparent px-1 py-0.5">
            {STORES.map((s) => (
              <option key={s} value={s}>
                {SUPPLIERS[s].name}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="btn-secondary ml-auto flex items-center gap-1 px-2 py-1" onClick={() => downloadText(`${safeName(name)}-materiales.csv`, bomCsv(lines, own, boards), 'text/csv')}>
          <Download size={14} /> CSV
        </button>
      </div>
      <table className="w-full text-xs">
        <thead className="text-left text-slate-500">
          <tr>
            <th className="font-medium">{t('Pieza')}</th>
            <th className="pr-2 text-right font-medium">{t('Cant.')}</th>
            <th className="pr-2 text-right font-medium">{t('Unidad (USD)')}</th>
            <th className="pr-2 text-right font-medium">{t('Importe')}</th>
            <th>
              <span className="sr-only">{t('Buscar')}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <BomRow key={l.key} line={l} own={own} boards={boards} store={store} onPrice={setPrice} />
          ))}
        </tbody>
      </table>
      <p className="font-semibold text-slate-800">
        {t('Total: {0} USD', { 0: usd(total.usd) })}
        {total.missing > 0 ? <span className="font-normal text-amber-700"> {t('(faltan los precios de {0} líneas)', { 0: total.missing })}</span> : null}
      </p>
      <p className="text-xs text-slate-500">{t('Precios orientativos, copiados de las tiendas en diciembre de 2026, sin envío ni impuestos; LCSC suele pedir una cantidad mínima. Escribe el tuyo para corregirlos: se guarda en este navegador.')}</p>
    </div>
  );
}

/** Los fallos de fabricación y, si la placa es importada, lo que no coincide con el circuito. */
function withCircuit(report: DrcReport, imported: { readonly open: OpenBoard; readonly layout: PcbLayout } | null, circuit: Circuit): DrcReport {
  if (!imported) return report;
  const { board } = imported.layout;
  const issues = [...checkBoard(imported.open, circuit, resolveType, { x: board.x + board.width / 2, y: board.y + board.height / 2 }), ...report.issues];
  issues.sort((a, b) => Number(a.severity === 'warning') - Number(b.severity === 'warning'));
  return { ...report, issues };
}

type Source = 'kicad' | 'auto';

/** Placa importada ya leída; `error` si el proyecto trae una que no se puede abrir. */
function useOpenBoard(board: ImportedBoard | undefined): { readonly open: OpenBoard | null; readonly error: string | null } {
  const [state, setState] = useState<{ readonly of?: ImportedBoard; readonly open: OpenBoard | null; readonly error: string | null }>({ open: null, error: null });
  useEffect(() => {
    if (!board) return;
    let live = true;
    openBoard(board)
      .then((open) => live && setState({ of: board, open, error: null }))
      .catch((e: unknown) => live && setState({ of: board, open: null, error: kicadErrorText(e) }));
    return () => {
      live = false;
    };
  }, [board]);
  return board && state.of === board ? state : { open: null, error: null };
}

/** Traer, cambiar o quitar la placa hecha en KiCad. */
function BoardFile({ circuit, board, onBoard }: { readonly circuit: Circuit; readonly board: ImportedBoard | undefined; readonly onBoard: (b: ImportedBoard | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [removed, setRemoved] = useState<ImportedBoard | null>(null);
  const read = async (files: readonly File[]) => {
    const file = await readBoardFile(files);
    if (!file.ok) {
      setError(file.message);
      return;
    }
    try {
      onBoard(await joinBoard(file.text, file.name, circuit, resolveType, board));
      setError(null);
      setRemoved(null);
    } catch (e) {
      setError(kicadErrorText(e));
    }
  };
  return (
    <>
      <input
        ref={input}
        type="file"
        accept=".kicad_pcb,.zip,application/zip"
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
        data-testid="import-board-input"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          if (files.length > 0) void read(files);
        }}
      />
      <button type="button" className="btn-secondary flex items-center gap-1 px-2 py-0.5" title={t('Un archivo .kicad_pcb o el ZIP de la carpeta del proyecto')} onClick={() => input.current?.click()}>
        <Upload size={13} /> {board ? t('Actualizar desde KiCad') : t('Traer placa de KiCad')}
      </button>
      {board ? (
        <button
          type="button"
          className="btn-secondary flex items-center gap-1 px-2 py-0.5"
          onClick={() => {
            setRemoved(board);
            onBoard(null);
          }}
        >
          <Trash2 size={13} /> {t('Quitar la placa')}
        </button>
      ) : null}
      {removed && !board ? (
        <output className="flex items-center gap-1 text-slate-600">
          {t('Placa quitada del proyecto.')}
          <button type="button" className="flex items-center gap-1 text-blue-700 underline" onClick={() => onBoard(removed)}>
            <Undo2 size={12} /> {t('Deshacer')}
          </button>
        </output>
      ) : null}
      {error === null ? null : (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
    </>
  );
}

export interface PcbStudioProps {
  readonly circuit: Circuit;
  readonly name: string;
  /** Placa hecha en KiCad, si el proyecto la tiene. */
  readonly board: ImportedBoard | undefined;
  readonly onBoard: (board: ImportedBoard | null) => void;
  readonly onClose: () => void;
  readonly onOutput: (kind: PcbOutput, layout: PcbLayout, rules: PcbRules, board?: OpenBoard) => void;
}

/** Ventana de diseño de placa: una o dos caras (o la que viene de KiCad), revisión de reglas y lista de materiales. */
export default function PcbStudio({ circuit, name, board, onBoard, onClose, onOutput }: PcbStudioProps) {
  const [sides, setSides] = useState<1 | 2>(2);
  const [plane, setPlane] = useState(true);
  const [process, setProcess] = useState<PcbProcess>('fab');
  const [tab, setTab] = useState<'drc' | 'bom'>('drc');
  const [selected, setSelected] = useState<DrcIssue | null>(null);
  const [layers, setLayers] = useState<PreviewLayers>({ top: true, bottom: true, silk: true, inner: true });
  const [source, setSource] = useState<Source>('kicad');
  const { open, error } = useOpenBoard(board);
  const rules = PCB_RULES[process];
  const imported = useMemo(() => (open && source === 'kicad' ? { open, layout: boardLayout(open, circuit, resolveType) } : null), [open, source, circuit]);
  /** Mientras se lee la placa importada no se traza otra. */
  const loading = board !== undefined && source === 'kicad' && !open && error === null;
  const layout = useMemo(() => imported?.layout ?? (loading ? null : pcbLayout(circuit, resolveType, { sides, plane, rules })), [imported, loading, circuit, sides, plane, rules]);
  const report = useMemo(() => (layout ? withCircuit(runDrc(layout, rules), imported, circuit) : null), [layout, imported, circuit, rules]);
  const bom = useMemo(() => buildBom(circuit, resolveType, imported ? boardFootprints(imported.open) : undefined), [circuit, imported]);
  if (!layout || !report)
    return (
      <Modal wide title={t('Diseño de placa')} onClose={onClose}>
        <output className="text-sm text-slate-600">{t('Leyendo la placa de KiCad…')}</output>
      </Modal>
    );
  const grounded = layout.pads.some((p) => p.net === '0');
  const inner = layout.imported?.inner.length ?? 0;
  const output = (kind: PcbOutput) => onOutput(kind, layout, rules, imported?.open);

  const layerBox = (key: keyof PreviewLayers, label: string, color: string) => (
    <label className="flex items-center gap-1">
      <input type="checkbox" checked={layers[key]} onChange={(e) => setLayers({ ...layers, [key]: e.target.checked })} />
      <svg width="10" height="10" aria-hidden="true">
        <rect width="10" height="10" rx="2" fill={color} />
      </svg>
      {label}
    </label>
  );
  const tabButton = (id: typeof tab, label: string) => (
    <button type="button" aria-pressed={tab === id} onClick={() => setTab(id)} className={`flex-1 rounded px-2 py-1 text-xs font-medium ${tab === id ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>
      {label}
    </button>
  );
  const errors = report.issues.filter((i) => i.severity === 'error').length;

  return (
    <Modal
      wide
      title={t('Diseño de placa')}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn-secondary px-3 py-1" onClick={() => output('3d')}>
            {t('Ver en 3D')}
          </button>
          <button type="button" className="btn-secondary px-3 py-1" onClick={() => output('pdf')}>
            {t('PDF para calcar')}
          </button>
          <button type="button" className="btn-secondary px-3 py-1" onClick={() => output('kicad')}>
            {t('Proyecto de KiCad')}
          </button>
          <button type="button" className="btn-primary px-3 py-1" onClick={() => output('gerber')}>
            {t('Gerber para fabricar')}
          </button>
        </>
      }
    >
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
        {board ? (
          <label className="flex items-center gap-1">
            {t('Placa')}
            <select
              value={source}
              onChange={(e) => {
                setSource(e.target.value as Source);
                setSelected(null);
              }}
              className="max-w-52 rounded border border-slate-300 bg-transparent px-1 py-0.5"
            >
              <option value="kicad">{t('De KiCad: {0}', { 0: board.name })}</option>
              <option value="auto">{t('Trazado automático')}</option>
            </select>
          </label>
        ) : null}
        {imported ? null : <label className="flex items-center gap-1">
          {t('Caras')}
          <select
            value={sides}
            onChange={(e) => {
              setSides(e.target.value === '2' ? 2 : 1);
              setSelected(null);
            }}
            className="rounded border border-slate-300 bg-transparent px-1 py-0.5"
          >
            <option value={1}>{t('Una cara')}</option>
            <option value={2}>{t('Dos caras')}</option>
          </select>
        </label>}
        <label className="flex items-center gap-1">
          {t('Fabricación')}
          <select
            value={process}
            onChange={(e) => {
              setProcess(e.target.value as PcbProcess);
              setSelected(null);
            }}
            className="rounded border border-slate-300 bg-transparent px-1 py-0.5"
          >
            {PROCESSES.map((p) => (
              <option key={p} value={p}>
                {processLabel(p)}
              </option>
            ))}
          </select>
        </label>
        {imported ? null : <label className="flex items-center gap-1" title={grounded ? undefined : t('El circuito no tiene ninguna tierra')}>
          <input
            type="checkbox"
            checked={plane && sides === 2 && grounded}
            disabled={sides === 1 || !grounded}
            onChange={(e) => {
              setPlane(e.target.checked);
              setSelected(null);
            }}
          />
          {t('Plano de tierra')}
        </label>}
        <span className="text-slate-500">
          {imported
            ? t('{0} × {1} mm · {2} capas · {3} vías', { 0: fmtMm(layout.board.width * PITCH_MM), 1: fmtMm(layout.board.height * PITCH_MM), 2: inner + 2, 3: layout.vias.length })
            : t('{0} × {1} mm · {2} vías · {3} puentes', { 0: fmtMm(layout.board.width * PITCH_MM), 1: fmtMm(layout.board.height * PITCH_MM), 2: layout.vias.length, 3: layout.jumpers.length })}
        </span>
        <BoardFile
          circuit={circuit}
          board={board}
          onBoard={(b) => {
            onBoard(b);
            setSource('kicad');
            setSelected(null);
          }}
        />
        {error === null ? null : (
          <p role="alert" className="text-red-700">
            {t('No se ha podido abrir la placa guardada: {0}', { 0: error })}
          </p>
        )}
      </div>
      <div className="grid gap-4 md:grid-cols-[3fr_2fr]">
        <div>
          <PcbPreview layout={layout} name={name} layers={layers} issues={report.issues} selected={selected} />
          <div className="mt-2 flex flex-wrap gap-3 text-xs">
            {layout.sides === 2 ? layerBox('top', t('Cobre de arriba'), '#dc2626') : null}
            {layerBox('bottom', t('Cobre de abajo'), '#2563eb')}
            {inner > 0 ? layerBox('inner', t('Capas interiores'), '#a16207') : null}
            {layerBox('silk', t('Piezas'), '#e2e8f0')}
          </div>
        </div>
        <div className="min-w-0">
          <div className="mb-2 flex gap-1 rounded border border-slate-200 p-1">
            {tabButton('drc', errors > 0 ? t('Reglas ({0})', { 0: errors }) : t('Reglas'))}
            {tabButton('bom', t('Materiales'))}
          </div>
          {tab === 'drc' ? <DrcList report={report} selected={selected} onSelect={setSelected} /> : <BomTable lines={bom} name={name} />}
        </div>
      </div>
    </Modal>
  );
}
