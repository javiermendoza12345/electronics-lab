import { cellId } from '@elab/plc';
import { LADDER_COLUMNS, LADDER_MAX_ROWS, type LadderCell, type LadderRung } from '@elab/schema';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import type { LadderSelection } from '../../stores/plc-store';
import { addRow, addRung, cellFor, hasLink, moveRung, removeRow, removeRung, setCell, setComment, toggleLink, type LadderTool } from './ladder-ops';
import { usePlc, usePlcStore } from './plc-context';
import { t } from '../../app/i18n';

const TOOLS: readonly { readonly tool: LadderTool; readonly label: string; readonly short: string }[] = [
  { tool: { kind: 'contact', mode: 'no' }, label: t('Contacto normalmente abierto'), short: '-| |-' },
  { tool: { kind: 'contact', mode: 'nc' }, label: t('Contacto normalmente cerrado'), short: '-|/|-' },
  { tool: { kind: 'contact', mode: 'p' }, label: t('Contacto de flanco de subida'), short: '-|P|-' },
  { tool: { kind: 'contact', mode: 'n' }, label: t('Contacto de flanco de bajada'), short: '-|N|-' },
  { tool: { kind: 'coil', mode: 'normal' }, label: t('Bobina'), short: '-( )-' },
  { tool: { kind: 'coil', mode: 'negated' }, label: t('Bobina negada'), short: '-(/)-' },
  { tool: { kind: 'coil', mode: 'set' }, label: t('Bobina Set (activar)'), short: '-(S)-' },
  { tool: { kind: 'coil', mode: 'reset' }, label: t('Bobina Reset (desactivar)'), short: '-(R)-' },
  { tool: { kind: 'fb', type: 'TON' }, label: t('Temporizador a la conexión (TON)'), short: 'TON' },
  { tool: { kind: 'fb', type: 'TOF' }, label: t('Temporizador a la desconexión (TOF)'), short: 'TOF' },
  { tool: { kind: 'fb', type: 'TP' }, label: t('Temporizador de impulso (TP)'), short: 'TP' },
  { tool: { kind: 'fb', type: 'CTU' }, label: t('Contador ascendente (CTU)'), short: 'CTU' },
  { tool: { kind: 'fb', type: 'CTD' }, label: t('Contador descendente (CTD)'), short: 'CTD' },
  { tool: { kind: 'wire' }, label: t('Cable horizontal'), short: '———' },
];

/** Editor de Ladder: escalones en una rejilla de 8 columnas con ramas en paralelo. */
export function LadderEditor({ power, highlight }: { readonly power: Readonly<Record<string, number>> | null; readonly highlight: ReadonlySet<string> }) {
  const rungs = usePlc((s) => s.plc.rungs);
  const sel = usePlc((s) => s.ladderSelection);
  const store = usePlcStore();
  const update = (fn: (r: readonly LadderRung[]) => LadderRung[]) => store.getState().update((p) => ({ ...p, rungs: fn(p.rungs) }));
  const selected = sel ? (rungs[sel.rung]?.cells[sel.row]?.[sel.col] ?? null) : null;
  const rung = sel ? rungs[sel.rung] : undefined;

  const apply = (tool: LadderTool) => {
    if (!sel) return;
    update((r) => setCell(r, sel, cellFor(tool, selected, r)));
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div role="toolbar" aria-label={t('Elementos de Ladder')} className="flex flex-wrap items-center gap-1 border-b border-slate-200 bg-slate-50 px-2 py-1.5">
        {TOOLS.map((t) => (
          <button key={t.label} type="button" disabled={!sel} title={t.label} aria-label={t.label} onClick={() => apply(t.tool)} className="rounded-md border border-slate-300 bg-surface px-1.5 py-0.5 font-mono text-[11px] hover:bg-blue-50 disabled:opacity-40">
            {t.short}
          </button>
        ))}
        <span className="mx-1 h-5 w-px bg-slate-300" />
        <ToolButton disabled={!sel || !rung || sel.col === 0 || sel.row >= rung.cells.length - 1} onClick={() => sel && update((r) => toggleLink(r, sel))} label={t('Unir con la fila de abajo')}>
          {t('┃ Unir abajo')}
        </ToolButton>
        <ToolButton disabled={!sel || selected === null} onClick={() => sel && update((r) => setCell(r, sel, null))} label={t('Vaciar la celda')}>
          {t('Vaciar')}
        </ToolButton>
        <span className="mx-1 h-5 w-px bg-slate-300" />
        <ToolButton disabled={!sel || !rung || rung.cells.length >= LADDER_MAX_ROWS} onClick={() => sel && update((r) => addRow(r, sel.rung, sel.row))} label={t('Añadir una rama debajo')}>
          <Plus size={12} /> {t('Rama')}
        </ToolButton>
        <ToolButton
          disabled={!sel || !rung || rung.cells.length <= 1}
          onClick={() => {
            if (!sel) return;
            update((r) => removeRow(r, sel.rung, sel.row));
            store.getState().selectCell(null);
          }}
          label={t('Quitar la rama seleccionada')}
        >
          <Trash2 size={12} /> {t('Rama')}
        </ToolButton>
      </div>
      {sel && selected ? <CellProperties sel={sel} cell={selected} onChange={(c) => update((r) => setCell(r, sel, c))} /> : null}
      <div className="min-h-0 flex-1 space-y-3 overflow-auto p-3">
        {rungs.length === 0 ? <p className="text-sm text-slate-500">{t('El programa está vacío. Añade un escalón y coloca contactos y bobinas en sus celdas.')}</p> : null}
        {rungs.map((r, i) => (
          <Rung key={i} index={i} rung={r} sel={sel} power={power} highlight={highlight} update={update} count={rungs.length} />
        ))}
        <button type="button" onClick={() => update((r) => addRung(r, null))} className="flex items-center gap-1 rounded border border-dashed border-slate-400 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50">
          <Plus size={14} /> {t('Nuevo escalón')}
        </button>
      </div>
    </div>
  );
}

function ToolButton({ disabled, onClick, label, children }: { readonly disabled: boolean; readonly onClick: () => void; readonly label: string; readonly children: ReactNode }) {
  return (
    <button type="button" disabled={disabled} title={label} aria-label={label} onClick={onClick} className="flex items-center gap-1 rounded-md border border-slate-300 bg-surface px-1.5 py-0.5 text-[11px] hover:bg-blue-50 disabled:opacity-40">
      {children}
    </button>
  );
}

interface RungProps {
  readonly index: number;
  readonly rung: LadderRung;
  readonly sel: LadderSelection | null;
  readonly power: Readonly<Record<string, number>> | null;
  readonly highlight: ReadonlySet<string>;
  readonly count: number;
  readonly update: (fn: (r: readonly LadderRung[]) => LadderRung[]) => void;
}

function Rung({ index, rung, sel, power, highlight, count, update }: RungProps) {
  const store = usePlcStore();
  return (
    <section aria-label={t('Escalón {0}', { 0: index + 1 })} className="rounded border border-slate-200 bg-surface">
      <header className="flex items-center gap-2 border-b border-slate-100 px-2 py-1">
        <span className="text-xs font-semibold text-slate-600">{t('Escalón')} {index + 1}</span>
        <input
          value={rung.comment}
          onChange={(e) => update((r) => setComment(r, index, e.target.value))}
          placeholder={t('Comentario')}
          aria-label={t('Comentario del escalón {0}', { 0: index + 1 })}
          maxLength={500}
          className="min-w-0 flex-1 rounded border border-transparent px-1 py-0.5 text-xs text-slate-600 hover:border-slate-200 focus:border-slate-300"
        />
        <IconButton label={t('Subir el escalón')} disabled={index === 0} onClick={() => update((r) => moveRung(r, index, -1))}>
          <ArrowUp size={13} />
        </IconButton>
        <IconButton label={t('Bajar el escalón')} disabled={index === count - 1} onClick={() => update((r) => moveRung(r, index, 1))}>
          <ArrowDown size={13} />
        </IconButton>
        <IconButton label={t('Insertar un escalón debajo')} disabled={false} onClick={() => update((r) => addRung(r, index))}>
          <Plus size={13} />
        </IconButton>
        <IconButton
          label={t('Borrar el escalón')}
          disabled={false}
          onClick={() => {
            update((r) => removeRung(r, index));
            store.getState().selectCell(null);
          }}
        >
          <Trash2 size={13} />
        </IconButton>
      </header>
      <div className="flex px-1 py-1">
        <div className="w-1 shrink-0 bg-slate-700" aria-hidden="true" />
        <fieldset aria-label={t('Celdas del escalón {0}', { 0: index + 1 })} className="grid min-w-0 flex-1" style={{ gridTemplateColumns: `repeat(${LADDER_COLUMNS}, minmax(72px, 1fr))` }}>
          {rung.cells.map((row, ri) => (
            <div key={ri} className="contents">
              {row.map((cell, ci) => {
                const id = cellId(index, ri, ci);
                const isSel = sel?.rung === index && sel.row === ri && sel.col === ci;
                return (
                  <CellView
                    key={id}
                    id={id}
                    cell={cell}
                    selected={isSel}
                    energized={power ? power[id] === 1 : null}
                    error={highlight.has(id)}
                    linkUp={ri > 0 && hasLink(rung, ri - 1, ci)}
                    linkDown={hasLink(rung, ri, ci)}
                    onSelect={() => store.getState().selectCell({ rung: index, row: ri, col: ci })}
                  />
                );
              })}
            </div>
          ))}
        </fieldset>
        <div className="w-1 shrink-0 bg-slate-700" aria-hidden="true" />
      </div>
    </section>
  );
}

function IconButton({ label, disabled, onClick, children }: { readonly label: string; readonly disabled: boolean; readonly onClick: () => void; readonly children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick} className="rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30">
      {children}
    </button>
  );
}

interface CellViewProps {
  readonly id: string;
  readonly cell: LadderCell | null;
  readonly selected: boolean;
  /** null: el PLC no está en RUN. */
  readonly energized: boolean | null;
  readonly error: boolean;
  readonly linkUp: boolean;
  readonly linkDown: boolean;
  readonly onSelect: () => void;
}

function cellLabel(cell: LadderCell | null): string {
  if (!cell) return t('vacía');
  switch (cell.kind) {
    case 'wire':
      return 'cable';
    case 'contact':
      return t('contacto {0} {1}', { 0: { no: 'NA', nc: 'NC', p: 'de flanco de subida', n: 'de flanco de bajada' }[cell.mode], 1: cell.operand });
    case 'coil':
      return t('bobina {0} {1}', { 0: { normal: '', negated: 'negada', set: 'Set', reset: 'Reset' }[cell.mode], 1: cell.operand });
    case 'fb':
      return `${cell.type} ${cell.instance} ${cell.preset}`;
  }
}

function CellView({ id, cell, selected, energized, error, linkUp, linkDown, onSelect }: CellViewProps) {
  const stroke = energized ? '#16a34a' : '#334155';
  let ring = 'border-transparent';
  if (error) ring = 'border-red-500 bg-red-50';
  else if (selected) ring = 'border-blue-500 bg-blue-50';
  return (
    <button type="button" aria-pressed={selected} aria-label={t('Celda {0}: {1}', { 0: id, 1: cellLabel(cell) })} data-cell={id} data-power={energized === null ? undefined : String(energized)} onClick={onSelect} className={`relative h-14 border ${ring} hover:bg-slate-50`}>
      <svg viewBox="0 0 100 60" className="absolute inset-0 h-full w-full" aria-hidden="true">
        {linkUp ? <line x1="1" y1="0" x2="1" y2="30" stroke="#334155" strokeWidth="2.5" /> : null}
        {linkDown ? <line x1="1" y1="30" x2="1" y2="60" stroke="#334155" strokeWidth="2.5" /> : null}
        {cell ? <CellSymbol cell={cell} stroke={stroke} /> : <line x1="0" y1="30" x2="100" y2="30" stroke="#e2e8f0" strokeDasharray="3 4" />}
      </svg>
    </button>
  );
}

function CellSymbol({ cell, stroke }: { readonly cell: LadderCell; readonly stroke: string }) {
  const sw = 2;
  switch (cell.kind) {
    case 'wire':
      return <line x1="0" y1="30" x2="100" y2="30" stroke={stroke} strokeWidth={sw} />;
    case 'contact':
      return (
        <g stroke={stroke} strokeWidth={sw} fill="none">
          <path d="M0 30H40M60 30H100M40 18V42M60 18V42" />
          {cell.mode === 'nc' ? <path d="M38 44L62 16" /> : null}
          {cell.mode === 'p' || cell.mode === 'n' ? (
            <text x="50" y="35" textAnchor="middle" fontSize="13" stroke="none" fill={stroke}>
              {cell.mode.toUpperCase()}
            </text>
          ) : null}
          <Operand text={cell.operand} />
        </g>
      );
    case 'coil':
      return (
        <g stroke={stroke} strokeWidth={sw} fill="none">
          <path d="M0 30H38M62 30H100M42 17Q33 30 42 43M58 17Q67 30 58 43" />
          {cell.mode === 'negated' ? <path d="M42 42L58 18" /> : null}
          {cell.mode === 'set' || cell.mode === 'reset' ? (
            <text x="50" y="35" textAnchor="middle" fontSize="13" stroke="none" fill={stroke}>
              {cell.mode === 'set' ? 'S' : 'R'}
            </text>
          ) : null}
          <Operand text={cell.operand} />
        </g>
      );
    case 'fb':
      return (
        <g stroke={stroke} strokeWidth={sw} fill="none">
          <path d="M0 30H18M82 30H100" />
          <rect x="18" y="8" width="64" height="48" fill="#fff" />
          <text x="50" y="22" textAnchor="middle" fontSize="11" stroke="none" fill="#0f172a" fontWeight="600">
            {cell.instance}
          </text>
          <text x="50" y="36" textAnchor="middle" fontSize="11" stroke="none" fill="#475569">
            {cell.type}
          </text>
          <text x="50" y="50" textAnchor="middle" fontSize="10" stroke="none" fill="#475569">
            {cell.preset}
          </text>
        </g>
      );
  }
}

function Operand({ text }: { readonly text: string }) {
  return (
    <text x="50" y="11" textAnchor="middle" fontSize="11" stroke="none" fill={text ? '#0f172a' : '#dc2626'}>
      {text || '?'}
    </text>
  );
}

/** Propiedades de la celda seleccionada: variable o dirección, o los datos del bloque. */
function CellProperties({ sel, cell, onChange }: { readonly sel: LadderSelection; readonly cell: LadderCell; readonly onChange: (c: LadderCell) => void }) {
  const id = cellId(sel.rung, sel.row, sel.col);
  const field = 'rounded-md border border-slate-300 px-1.5 py-0.5 font-mono text-xs';
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-surface px-2 py-1.5 text-xs" aria-label={t('Propiedades de la celda {0}', { 0: id })}>
      <span className="text-slate-500">{t('Celda')} {id}</span>
      {cell.kind === 'contact' || cell.kind === 'coil' ? (
        <label className="flex items-center gap-1">
          <span>{t('Variable o dirección')}</span>
          <input value={cell.operand} onChange={(e) => onChange({ ...cell, operand: e.target.value })} placeholder={t('marcha, T1.Q, %IX0.0')} maxLength={64} className={`${field} w-36`} />
        </label>
      ) : null}
      {cell.kind === 'fb' ? (
        <>
          <label className="flex items-center gap-1">
            <span>{t('Instancia')}</span>
            <input value={cell.instance} onChange={(e) => onChange({ ...cell, instance: e.target.value })} maxLength={32} className={`${field} w-20`} />
          </label>
          <label className="flex items-center gap-1">
            {cell.type === 'CTU' || cell.type === 'CTD' ? t('Preselección (PV)') : t('Tiempo (PT)')}
            <input value={cell.preset} onChange={(e) => onChange({ ...cell, preset: e.target.value })} maxLength={64} className={`${field} w-20`} />
          </label>
          {cell.type === 'CTU' || cell.type === 'CTD' ? (
            <label className="flex items-center gap-1">
              {cell.type === 'CTU' ? t('Reset (R)') : t('Carga (LD)')}
              <input value={cell.reset ?? ''} onChange={(e) => onChange(e.target.value ? { ...cell, reset: e.target.value } : withoutReset(cell))} placeholder={t('variable o %IX…')} maxLength={64} className={`${field} w-28`} />
            </label>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function withoutReset(cell: Extract<LadderCell, { kind: 'fb' }>): LadderCell {
  return { kind: 'fb', instance: cell.instance, type: cell.type, preset: cell.preset };
}
