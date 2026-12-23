import { FileDown, Gauge } from 'lucide-react';
import { useDeferredValue, useMemo, useState, type ReactNode } from 'react';
import { resolveType } from '../../app/catalog';
import { t } from '../../app/i18n';
import { boardSpec } from '../../stores/boards';
import { defaultSignals, signalsOf } from '../../stores/simulation';
import { sourceFile } from '@elab/arduino';
import { useAdvice } from '../editor/AdvicePanel';
import { useEditor, useEditorStore } from '../editor/editor-context';
import { Modal } from '../editor/parts/Modal';
import { sheetsPdf } from '../editor/pcb/pdf';
import { loadAuthor, saveAuthor } from './author';
import { analogMeasurements, digitalMeasurements, liveMeasurements, type Measurements } from './data';
import { SheetPreview } from './SheetPreview';
import { practiceReport, type ReportAuthor, type ReportProgram } from './report';

const FIELD = 'w-full rounded-md border border-slate-300 bg-surface px-2 py-1.5';

interface ReportDialogProps {
  /** Lanza el análisis elegido en el panel de simulación. */
  readonly onMeasure: () => void;
  readonly onDownload: (bytes: Uint8Array<ArrayBuffer>) => void;
  readonly onClose: () => void;
}

/** Informe de práctica: se rellena a la izquierda y a la derecha se ve el PDF que saldrá. */
export function ReportDialog({ onMeasure, onDownload, onClose }: ReportDialogProps) {
  const store = useEditorStore();
  const name = useEditor((s) => s.project.name);
  const texts = useEditor((s) => s.project.report);
  const circuit = useEditor((s) => s.history.present);
  const setReport = useEditor((s) => s.setReport);
  const [author, setAuthor] = useState(loadAuthor);
  const [materials, setMaterials] = useState(true);
  const [program, setProgram] = useState(true);
  const [date] = useState(() => new Date());
  const source = useMeasurements();
  const programs = useBoardPrograms();
  const advice = useAdvice();

  const live = { title: name, author, date, texts: texts ?? {}, circuit, resolve: resolveType, measurements: source.measurements, advice: source.mode === 'analog' ? advice : [], programs, include: { materials, program } };
  // Escribir no espera a que se rehaga la vista previa.
  const shown = useDeferredValue(useMemo(() => live, [name, author, date, texts, circuit, source.measurements, source.mode, advice, programs, materials, program])); // eslint-disable-line react-hooks/exhaustive-deps
  const sheets = useMemo(() => practiceReport(shown), [shown]);

  const editAuthor = (change: Partial<ReportAuthor>) => {
    const next = { ...author, ...change };
    setAuthor(next);
    saveAuthor(next);
  };
  const input = (label: string, key: keyof ReportAuthor) => (
    <label className="block min-w-0 flex-1 space-y-1">
      <span className="font-medium text-slate-700">{label}</span>
      <input value={author[key]} maxLength={200} onChange={(e) => editAuthor({ [key]: e.target.value })} className={FIELD} />
    </label>
  );
  const area = (label: string, key: 'objective' | 'procedure' | 'conclusions', rows: number, hint: string) => (
    <label className="block space-y-1">
      <span className="font-medium text-slate-700">{label}</span>
      <textarea value={texts?.[key] ?? ''} rows={rows} maxLength={20_000} placeholder={hint} onChange={(e) => setReport({ [key]: e.target.value })} className={FIELD} />
    </label>
  );

  return (
    <Modal
      wide
      title={t('Informe de práctica')}
      onClose={onClose}
      footer={
        <button
          type="button"
          className="btn-primary"
          onClick={() => onDownload(sheetsPdf(practiceReport({ ...live, title: store.getState().project.name }), `${t('Informe de práctica')}: ${name}`))}
        >
          <FileDown size={15} /> {t('Descargar PDF')}
        </button>
      }
    >
      <div className="grid gap-5 md:grid-cols-2">
        <div className="min-w-0 space-y-3">
          <div className="flex gap-3">
            {input(t('Autor'), 'name')}
            {input(t('Asignatura o grupo'), 'course')}
          </div>
          {input(t('Profesor'), 'teacher')}
          <Measured source={source} onMeasure={onMeasure} />
          {area(t('Objetivo'), 'objective', 2, t('Qué se quiere comprobar con esta práctica.'))}
          {area(t('Procedimiento'), 'procedure', 3, t('Pasos seguidos (opcional).'))}
          {area(t('Conclusiones'), 'conclusions', 5, t('Qué se midió, si coincide con lo calculado y por qué. Si lo dejas vacío, salen renglones para escribir a mano.'))}
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            <Check label={t('Lista de materiales')} checked={materials} onChange={setMaterials} />
            {programs.length > 0 ? <Check label={t('Programa de la placa')} checked={program} onChange={setProgram} /> : null}
          </div>
          <p className="text-xs text-slate-500">{t('El objetivo, el procedimiento y las conclusiones se guardan con el proyecto. Tus datos se quedan en este navegador.')}</p>
        </div>
        <section aria-label={t('Vista previa del informe')} className="min-w-0 space-y-3 rounded-md bg-slate-100 p-3 md:sticky md:top-0 md:max-h-[70vh] md:self-start md:overflow-y-auto">
          {sheets.map((sheet) => (
            <SheetPreview key={sheet.title} sheet={sheet} />
          ))}
        </section>
      </div>
    </Modal>
  );
}

function Check({ label, checked, onChange }: { readonly label: string; readonly checked: boolean; readonly onChange: (on: boolean) => void }) {
  return (
    <label className="flex items-center gap-1.5">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /> <span>{label}</span>
    </label>
  );
}

interface Source {
  readonly mode: 'analog' | 'digital' | 'live';
  readonly measurements: Measurements | null;
  /** Señales que se pueden elegir (transitorio y respuesta en frecuencia). */
  readonly signals: readonly { readonly id: string; readonly label: string }[];
  readonly chosen: readonly string[];
  readonly choose: (ids: readonly string[]) => void;
  /** Vuelve a leer los instrumentos de la simulación en tiempo real; null si no está en marcha. */
  readonly refresh: (() => void) | null;
}

/** Resultados del análisis elegido, solo si corresponden al circuito tal como está ahora. */
function useMeasurements(): Source {
  const store = useEditorStore();
  const analysis = useEditor((s) => s.project.simulation.analysis);
  const ambient = useEditor((s) => s.project.simulation.ambient);
  const components = useEditor((s) => s.history.present.components);
  const output = useEditor((s) => (s.output?.circuitRevision === s.circuitRevision ? s.output : null));
  const variation = useEditor((s) => (s.variationOutput?.circuitRevision === s.circuitRevision ? s.variationOutput : null));
  const digital = useEditor((s) => (s.digitalOutput?.circuitRevision === s.circuitRevision ? s.digitalOutput : null));
  const running = useEditor((s) => s.live.status === 'running' && s.live.frame !== null);
  const readFrame = () => {
    const { live } = store.getState();
    return live.status === 'running' ? live.frame : null;
  };
  // En tiempo real se congela un instante: si no, el informe cambiaría mientras se escribe.
  const [frame, setFrame] = useState(readFrame);
  const [picked, setPicked] = useState<readonly string[] | null>(null);
  const chosen = useMemo(() => picked ?? (output ? defaultSignals(output.circuit) : []), [picked, output]);
  let mode: Source['mode'] = 'analog';
  if (analysis === 'interactive') mode = 'live';
  else if (analysis === 'digital') mode = 'digital';
  const measurements = useMemo(() => {
    if (mode === 'live') return frame ? liveMeasurements(frame, components) : null;
    if (mode === 'digital') return digital ? digitalMeasurements(digital) : null;
    return output ? analogMeasurements({ output, variation, components, ambient, signals: chosen }) : null;
  }, [mode, frame, digital, output, variation, components, ambient, chosen]);
  const signals = mode === 'analog' && output && output.result.analysis !== 'op' ? signalsOf(output.circuit) : [];
  return { mode, measurements, signals, chosen, choose: setPicked, refresh: mode === 'live' && running ? () => setFrame(readFrame()) : null };
}

/** De dónde salen las mediciones, qué señales se incluyen y cómo obtenerlas si faltan. */
function Measured({ source, onMeasure }: { readonly source: Source; readonly onMeasure: () => void }) {
  const sim = useEditor((s) => s.simulation);
  const running = sim.status === 'running';
  const { mode, measurements, signals, chosen, choose, refresh } = source;
  let action: ReactNode = null;
  if (refresh) {
    action = (
      <button type="button" className="btn-secondary" onClick={refresh}>
        <Gauge size={15} /> {t('Tomar las lecturas de ahora')}
      </button>
    );
  } else if (mode !== 'live' && !measurements) {
    action = (
      <button type="button" className="btn-secondary" disabled={running} onClick={onMeasure}>
        <Gauge size={15} /> {running ? t('Midiendo…') : t('Medir el circuito')}
      </button>
    );
  }
  let missing: string | null = null;
  if (!measurements) missing = mode === 'live' ? t('Para incluir lecturas, pon en marcha el circuito y abre el informe mientras funciona o en pausa.') : t('No hay resultados del circuito tal como está ahora.');
  return (
    <fieldset className={`space-y-2 rounded-md border p-3 ${measurements ? 'border-slate-200' : 'border-amber-200 bg-amber-50'}`}>
      <legend className="px-1 font-medium text-slate-700">{t('Mediciones')}</legend>
      <p className="text-slate-600">{measurements?.conditions ?? missing}</p>
      {sim.status === 'error' && !measurements ? (
        <p role="alert" className="text-red-800">
          {sim.message}
        </p>
      ) : null}
      {signals.length > 0 ? (
        <div className="flex max-h-24 flex-wrap gap-x-4 gap-y-1 overflow-y-auto">
          {signals.map((s) => (
            <Check key={s.id} label={s.label} checked={chosen.includes(s.id)} onChange={(on) => choose(on ? [...chosen, s.id] : chosen.filter((x) => x !== s.id))} />
          ))}
        </div>
      ) : null}
      {action}
    </fieldset>
  );
}

/** Programa y salida serie de cada placa del circuito que tenga uno guardado. */
function useBoardPrograms(): readonly ReportProgram[] {
  const store = useEditorStore();
  const components = useEditor((s) => s.history.present.components);
  const code = useEditor((s) => s.project.code);
  return useMemo(
    () =>
      components.flatMap((c) => {
        const board = boardSpec(c.typeId);
        const text = board ? code?.find((u) => u.boardComponentId === c.id)?.files[sourceFile(board)] : undefined;
        // La salida serie es la del momento de abrir el informe, como las lecturas.
        return text?.trim() ? [{ ref: c.ref, source: text, serial: store.getState().serialLog[c.id] ?? '' }] : [];
      }),
    [store, components, code],
  );
}
