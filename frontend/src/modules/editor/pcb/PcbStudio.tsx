import { AlertTriangle, CheckCircle2, CircleX, Download, ExternalLink, Undo2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { Circuit } from '@elab/schema';
import { resolveType } from '../../../app/catalog';
import { t } from '../../../app/i18n';
import { downloadText } from '../../../storage';
import { Modal } from '../parts/Modal';
import { bomCsv, bomTotal, buildBom, loadUserPrices, saveUserPrices, unitPrice, type BomLine, type UserPrices } from './bom';
import { fmtMm, runDrc, type DrcIssue, type DrcReport } from './drc';
import { safeName } from './gerber';
import { pcbLayout, type PcbLayout } from './layout';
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

/** Ventana de diseño de placa: una o dos caras, revisión de reglas y lista de materiales. */
export default function PcbStudio({ circuit, name, onClose, onOutput }: { readonly circuit: Circuit; readonly name: string; readonly onClose: () => void; readonly onOutput: (kind: PcbOutput, layout: PcbLayout, rules: PcbRules) => void }) {
  const [sides, setSides] = useState<1 | 2>(2);
  const [plane, setPlane] = useState(true);
  const [process, setProcess] = useState<PcbProcess>('fab');
  const [tab, setTab] = useState<'drc' | 'bom'>('drc');
  const [selected, setSelected] = useState<DrcIssue | null>(null);
  const [layers, setLayers] = useState<PreviewLayers>({ top: true, bottom: true, silk: true });
  const rules = PCB_RULES[process];
  const layout = useMemo(() => pcbLayout(circuit, resolveType, { sides, plane, rules }), [circuit, sides, plane, rules]);
  const report = useMemo(() => runDrc(layout, rules), [layout, rules]);
  const bom = useMemo(() => buildBom(circuit, resolveType), [circuit]);
  const grounded = layout.pads.some((p) => p.net === '0');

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
          <button type="button" className="btn-secondary px-3 py-1" onClick={() => onOutput('3d', layout, rules)}>
            {t('Ver en 3D')}
          </button>
          <button type="button" className="btn-secondary px-3 py-1" onClick={() => onOutput('pdf', layout, rules)}>
            {t('PDF para calcar')}
          </button>
          <button type="button" className="btn-secondary px-3 py-1" onClick={() => onOutput('kicad', layout, rules)}>
            {t('Proyecto de KiCad')}
          </button>
          <button type="button" className="btn-primary px-3 py-1" onClick={() => onOutput('gerber', layout, rules)}>
            {t('Gerber para fabricar')}
          </button>
        </>
      }
    >
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
        <label className="flex items-center gap-1">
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
        </label>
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
        <label className="flex items-center gap-1" title={grounded ? undefined : t('El circuito no tiene ninguna tierra')}>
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
        </label>
        <span className="text-slate-500">
          {t('{0} × {1} mm · {2} vías · {3} puentes', { 0: fmtMm(layout.board.width * 2.54), 1: fmtMm(layout.board.height * 2.54), 2: layout.vias.length, 3: layout.jumpers.length })}
        </span>
      </div>
      <div className="grid gap-4 md:grid-cols-[3fr_2fr]">
        <div>
          <PcbPreview layout={layout} name={name} layers={layers} issues={report.issues} selected={selected} />
          <div className="mt-2 flex flex-wrap gap-3 text-xs">
            {sides === 2 ? layerBox('top', t('Cobre de arriba'), '#dc2626') : null}
            {layerBox('bottom', t('Cobre de abajo'), '#2563eb')}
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
