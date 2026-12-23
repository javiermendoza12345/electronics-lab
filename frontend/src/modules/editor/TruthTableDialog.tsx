import { bitOf, equationText, groupedValue, synthesize, type Cell, type Equation, type Group, type Literal, type SynthesisStyle } from '@elab/digital';
import { CircleX, Plus, X } from 'lucide-react';
import { Fragment, useMemo, useState, type ReactNode } from 'react';
import { editContext, resolveType } from '../../app/catalog';
import { t } from '../../app/i18n';
import { CircuitPreview } from '../../components/CircuitPreview';
import { drawTruthTable, nameProblems, type DrawnTable, type TruthTableSpec } from '../../truth-table/draw';
import { TABLE_EXAMPLES } from '../../truth-table/examples';
import { useEditor, useEditorStore } from './editor-context';
import { insertBuilt } from './insert-built';
import { KarnaughMap, groupColor } from './KarnaughMap';
import { Modal } from './parts/Modal';

const INPUT_NAMES = ['A', 'B', 'C', 'D'];
const INPUT_COUNTS = [2, 3, 4];
const OUTPUT_NAMES = ['Y', 'Z', 'W', 'V', 'Y5', 'Y6', 'Y7', 'Y8'];
const MAX_OUTPUTS = OUTPUT_NAMES.length;
const STYLES: readonly { readonly id: SynthesisStyle; readonly name: string }[] = [
  { id: 'sop', name: t('AND, OR y NOT, agrupando unos') },
  { id: 'pos', name: t('AND, OR y NOT, agrupando ceros') },
  { id: 'nand', name: t('Solo NAND') },
  { id: 'nor', name: t('Solo NOR') },
];

const blank = (inputs: number): Cell[] => Array.from({ length: 1 << inputs }, (): Cell => 0);
const EMPTY: TruthTableSpec = { inputs: INPUT_NAMES.slice(0, 3), outputs: [{ name: 'Y', cells: blank(3) }] };

const nextCell = (c: Cell): Cell => {
  if (c === 0) return 1;
  return c === 1 ? 'X' : 0;
};
const freeName = (names: readonly string[], used: readonly string[]): string => names.find((n) => !used.some((u) => u.toUpperCase() === n)) ?? names[0] ?? 'Y';

/** Cambia el número de entradas. La nueva es la menos significativa, así cada fila se reparte en dos iguales. */
function resize(spec: TruthTableSpec, count: number): TruthTableSpec {
  let { inputs, outputs } = spec;
  while (inputs.length < count) {
    inputs = [...inputs, freeName(INPUT_NAMES, [...inputs, ...outputs.map((o) => o.name)])];
    outputs = outputs.map((o) => ({ ...o, cells: o.cells.flatMap((c) => [c, c]) }));
  }
  while (inputs.length > count) {
    inputs = inputs.slice(0, -1);
    outputs = outputs.map((o) => ({ ...o, cells: o.cells.filter((_, row) => row % 2 === 0) }));
  }
  return { inputs, outputs };
}

/** De una tabla de verdad a sus compuertas: se rellena la tabla, se ve el mapa de Karnaugh y se dibuja el circuito. */
export default function TruthTableDialog({ onClose }: { readonly onClose: () => void }) {
  const store = useEditorStore();
  const [spec, setSpec] = useState<TruthTableSpec>(EMPTY);
  const [selected, setSelected] = useState(0);
  const [style, setStyle] = useState<SynthesisStyle>('sop');
  const [useXor, setUseXor] = useState(true);
  const mixed = useEditor((s) => s.history.present.components.some((c) => !/^(power\.ground|board\.breadboard)$/.test(c.typeId) && resolveType(c.typeId)?.models.digital === undefined));

  const problems = useMemo(() => nameProblems(spec), [spec]);
  const empty = spec.outputs.every((o) => o.cells.every((c) => c !== 1));
  const gates = useMemo(() => new Map(STYLES.map((s) => [s.id, synthesize(spec.outputs.map((o) => o.cells), s.id, useXor).gates])), [spec, useXor]);
  const drawn = useMemo((): DrawnTable | null => (empty || problems.length > 0 ? null : drawTruthTable(spec, style, useXor, editContext)), [spec, style, useXor, empty, problems]);
  const synthesis = useMemo(() => synthesize(spec.outputs.map((o) => o.cells), style, useXor), [spec, style, useXor]);

  const index = Math.min(selected, spec.outputs.length - 1);
  const output = spec.outputs[index];
  const solved = synthesis.outputs[index];
  const toggle = (which: number, row: number) => {
    setSelected(which);
    setSpec({ ...spec, outputs: spec.outputs.map((o, i) => (i === which ? { ...o, cells: o.cells.map((c, r) => (r === row ? nextCell(c) : c)) } : o)) });
  };
  const add = () => {
    if (!drawn) return;
    insertBuilt(store, drawn.built);
    onClose();
  };

  return (
    <Modal
      wide
      title={t('Crear un circuito desde una tabla de verdad')}
      onClose={onClose}
      footer={
        <button type="button" className="btn-primary" disabled={!drawn} onClick={add}>
          <Plus size={16} /> {t('Añadir al circuito')}
        </button>
      }
    >
      <div className="grid gap-5 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <section aria-label={t('Tabla')} className="min-w-0 space-y-3">
          <div className="space-y-1">
            <p className="text-slate-600">{t('Empieza con un ejemplo o rellena la tabla:')}</p>
            <ul className="flex flex-wrap gap-1.5" aria-label={t('Ejemplos')}>
              {TABLE_EXAMPLES.map((e) => (
                <li key={e.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setSpec(e.spec);
                      setSelected(0);
                    }}
                    className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs text-slate-700 hover:bg-slate-100"
                  >
                    {e.name}
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <div className="flex items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-slate-700">
              {t('Entradas')}
              <select value={spec.inputs.length} onChange={(e) => setSpec(resize(spec, Number(e.target.value)))} className="rounded border border-slate-300 bg-surface px-1.5 py-0.5 text-slate-900">
                {INPUT_COUNTS.map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="btn-secondary px-2 py-0.5 text-xs"
              disabled={spec.outputs.length >= MAX_OUTPUTS}
              onClick={() => {
                const name = freeName(OUTPUT_NAMES, [...spec.inputs, ...spec.outputs.map((o) => o.name)]);
                setSpec({ ...spec, outputs: [...spec.outputs, { name, cells: blank(spec.inputs.length) }] });
                setSelected(spec.outputs.length);
              }}
            >
              <Plus size={14} /> {t('Otra salida')}
            </button>
          </div>
          <TableEditor spec={spec} selected={index} onSelect={setSelected} onToggle={toggle} onChange={setSpec} />
          <p className="text-xs text-slate-600">{t('Pulsa una salida para pasar de 0 a 1 y a X. La X es una combinación que no importa: ayuda a simplificar más.')}</p>
        </section>

        <div className="min-w-0 space-y-4">
          {output && solved ? (
            <section aria-label={t('Simplificación')} className="space-y-2">
              <h3 className="font-semibold text-slate-800">{t('Mapa de Karnaugh de {0}', { 0: output.name })}</h3>
              <div className="flex flex-wrap items-start gap-4">
                <KarnaughMap inputs={spec.inputs} cells={output.cells} groups={solved.groups} onToggle={(row) => toggle(index, row)} />
                <GroupList groups={solved.groups} inputs={spec.inputs} style={style} />
              </div>
              <EquationLine name={output.name} equation={solved.equation} inputs={spec.inputs} />
            </section>
          ) : null}
          <section aria-label={t('Compuertas')} className="space-y-2">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
              <label className="flex items-center gap-2 text-slate-700">
                {t('Compuertas')}
                <select value={style} onChange={(e) => setStyle(e.target.value as SynthesisStyle)} className="min-w-0 rounded border border-slate-300 bg-surface px-1.5 py-0.5 text-slate-900">
                  {STYLES.map((s) => (
                    <option key={s.id} value={s.id}>
                      {`${s.name} (${gates.get(s.id) ?? 0})`}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex items-center gap-1.5 text-slate-700">
                <input type="checkbox" checked={useXor} disabled={style === 'nand' || style === 'nor'} onChange={(e) => setUseXor(e.target.checked)} />
                {t('Usar XOR si ahorra compuertas')}
              </label>
            </div>
            {problems.length > 0 ? (
              <ul role="alert" className="space-y-1 rounded-md border border-red-200 bg-red-50 p-2 text-slate-800">
                {problems.map((p) => (
                  <li key={p} className="flex items-center gap-1.5">
                    <CircleX size={15} className="shrink-0 text-red-800" /> {p}
                  </li>
                ))}
              </ul>
            ) : null}
            {mixed && drawn ? <p className="rounded bg-amber-50 px-2 py-1 text-xs text-amber-800">{t('Este proyecto tiene piezas que no son lógicas. La simulación digital solo admite piezas lógicas: para probar este circuito, créalo en un proyecto nuevo.')}</p> : null}
            {drawn ? <CircuitPreview circuit={drawn.built.circuit} /> : null}
            {empty ? <p className="rounded border border-dashed border-slate-300 p-6 text-center text-slate-600">{t('Pon a 1 las filas en las que la salida debe activarse y aquí verás el circuito.')}</p> : null}
          </section>
        </div>
      </div>
    </Modal>
  );
}

function TableEditor({ spec, selected, onSelect, onToggle, onChange }: { readonly spec: TruthTableSpec; readonly selected: number; readonly onSelect: (output: number) => void; readonly onToggle: (output: number, row: number) => void; readonly onChange: (spec: TruthTableSpec) => void }) {
  const { inputs, outputs } = spec;
  const rows = outputs[0]?.cells.length ?? 0;
  const nameField = (label: string, value: string, set: (name: string) => void, onFocus?: () => void) => (
    <input aria-label={label} value={value} maxLength={32} spellCheck={false} onFocus={onFocus} onChange={(e) => set(e.target.value.trim())} className="w-full min-w-9 rounded border border-transparent bg-transparent px-0.5 text-center font-semibold text-slate-900 hover:border-slate-300 focus:border-slate-400 focus:bg-surface" />
  );
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-center font-mono text-xs">
        <thead>
          <tr className="border-b border-slate-300">
            {inputs.map((name, i) => (
              // La posición es la identidad de la columna: el nombre cambia mientras se escribe.
              <th key={INPUT_NAMES[i]} scope="col" className="p-0.5">
                {nameField(t('Nombre de la entrada {0}', { 0: i + 1 }), name, (n) => onChange({ ...spec, inputs: inputs.map((x, k) => (k === i ? n : x)) }))}
              </th>
            ))}
            {outputs.map((o, i) => (
              <th key={OUTPUT_NAMES[i]} scope="col" className={`p-0.5 ${i === 0 ? 'border-l border-slate-300' : ''} ${i === selected ? 'bg-blue-50' : ''}`}>
                {nameField(t('Nombre de la salida {0}', { 0: i + 1 }), o.name, (n) => onChange({ ...spec, outputs: outputs.map((x, k) => (k === i ? { ...x, name: n } : x)) }), () => onSelect(i))}
                {outputs.length > 1 ? (
                  <button type="button" className="tool-btn mx-auto p-0" aria-label={t('Quitar la salida {0}', { 0: o.name })} title={t('Quitar la salida {0}', { 0: o.name })} onClick={() => onChange({ ...spec, outputs: outputs.filter((_, k) => k !== i) })}>
                    <X size={12} />
                  </button>
                ) : null}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: rows }, (_, row) => {
            const bits = inputs.map((_n, v) => bitOf(row, v, inputs.length));
            return (
              <tr key={row} className="border-b border-slate-100">
                {bits.map((b, v) => (
                  <td key={INPUT_NAMES[v]} className="text-slate-600">
                    {b}
                  </td>
                ))}
                {outputs.map((o, i) => (
                  <td key={OUTPUT_NAMES[i]} className={`p-0 ${i === 0 ? 'border-l border-slate-300' : ''} ${i === selected ? 'bg-blue-50' : ''}`}>
                    <button type="button" aria-label={t('{0} con {1}: {2}', { 0: o.name, 1: bits.join(''), 2: o.cells[row] ?? 0 })} onClick={() => onToggle(i, row)} className={`w-full min-w-6 rounded py-0.5 hover:bg-slate-200 ${o.cells[row] === 0 ? 'text-slate-500' : 'font-bold text-slate-900'}`}>
                      {o.cells[row]}
                    </button>
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Cada grupo del mapa con el término que da. */
function GroupList({ groups, inputs, style }: { readonly groups: readonly Group[]; readonly inputs: readonly string[]; readonly style: SynthesisStyle }) {
  if (groups.length === 0) return null;
  const ones = groupedValue(style) === 1;
  return (
    <ul className="min-w-40 flex-1 space-y-1 text-xs text-slate-700" aria-label={t('Grupos del mapa')}>
      {groups.map((g, i) => (
        <li key={g.cells.join()} className="flex items-baseline gap-1.5">
          <span className="size-2.5 shrink-0 translate-y-px rounded-sm" style={{ backgroundColor: groupColor(i) }} aria-hidden="true" />
          <span>
            <Formula equation={termOf(g, ones)} inputs={inputs} />
            <span className="text-slate-600">
              {' · '}
              {g.cells.length === 1 ? t('celda {0}', { 0: g.cells.join(', ') }) : t('celdas {0}', { 0: g.cells.join(', ') })}
              {g.essential ? ` · ${t('esencial')}` : ''}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Ecuación de un solo grupo: un producto si junta unos y una suma si junta ceros. */
function termOf(g: Group, ones: boolean): Equation {
  if (g.literals.length === 0) return { kind: 'constant', value: ones ? 1 : 0 };
  return ones ? { kind: 'sop', terms: [g.literals] } : { kind: 'pos', terms: [g.literals.map((l) => ({ ...l, negated: !l.negated }))] };
}

function EquationLine({ name, equation, inputs }: { readonly name: string; readonly equation: Equation; readonly inputs: readonly string[] }) {
  return (
    <div className="space-y-1">
      <p data-equation={name} className="rounded bg-slate-100 px-2 py-1 text-base text-slate-900">
        {name} = <Formula equation={equation} inputs={inputs} />
      </p>
      {equation.kind === 'xor' ? (
        <p className="text-xs text-slate-600">
          {equation.negated ? t('Es una XNOR: vale 1 cuando hay un número par de unos. Necesita menos compuertas que los grupos del mapa.') : t('Es una XOR: vale 1 cuando hay un número impar de unos. Necesita menos compuertas que los grupos del mapa.')}
        </p>
      ) : null}
    </div>
  );
}

/** Ecuación con la negación como raya encima; los lectores de pantalla y las copias reciben la versión con ′. */
function Formula({ equation, inputs }: { readonly equation: Equation; readonly inputs: readonly string[] }) {
  return (
    <span className="font-mono">
      <span className="sr-only">{equationText(equation, inputs)}</span>
      <span aria-hidden="true">{pretty(equation, inputs)}</span>
    </span>
  );
}

function pretty(eq: Equation, inputs: readonly string[]): ReactNode {
  const bar = (negated: boolean, body: ReactNode): ReactNode => (negated ? <span className="border-t border-current leading-none">{body}</span> : body);
  const join = (items: readonly ReactNode[], sign: string): ReactNode =>
    // Los términos salen siempre en el mismo orden y no guardan estado.
    items.map((it, i) => (
      <Fragment key={i}>
        {i > 0 ? sign : null}
        {it}
      </Fragment>
    ));
  const literals = (term: readonly Literal[], sign: string): ReactNode => join(term.map((l) => bar(l.negated, inputs[l.variable])), sign);
  switch (eq.kind) {
    case 'constant':
      return eq.value;
    case 'sop':
      return join(eq.terms.map((term) => literals(term, '·')), ' + ');
    case 'pos':
      return join(eq.terms.map((term) => (term.length > 1 && eq.terms.length > 1 ? <>({literals(term, ' + ')})</> : literals(term, ' + '))), '·');
    case 'xor':
      return bar(eq.negated, eq.variables.map((v) => inputs[v]).join(' ⊕ '));
  }
}
