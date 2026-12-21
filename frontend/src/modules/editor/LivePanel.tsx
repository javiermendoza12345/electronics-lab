import { BOARDS, HexError, parseIntelHex } from '@elab/arduino';
import { formatEngineering } from '@elab/component-sdk';
import type { ComponentInstance } from '@elab/schema';
import { Download, Hammer, Play, Square, Upload } from 'lucide-react';
import { useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { ARDUINO_EXAMPLES } from '../../app/arduino-examples';
import { resolveType } from '../../app/catalog';
import { CodeEditor } from '../../components/LazyCodeEditor';
import { downloadText } from '../../storage';
import type { DeviceState } from '@elab/arduino';
import type { LiveFrame, LiveState } from '../../stores/editor-store';
import { STAGE_LABEL, compileBoard, useBoardCompile, type BoardCompile } from '../../stores/compile';
import { SKETCH_FILE, boardProgram, exampleUnit, hexFileUnit, programIsStale, sketchUnit, textHash } from '../../stores/programs';
import type { CodeDiagnostic } from '../../components/CodeEditor';
import { LED_MAX_CURRENT, ledBrightness } from '../../stores/simulation';
import { useEditor, useEditorStore } from './editor-context';
import type { RealtimeControls } from './useRealtime';
import { formatRate, formatSimTime } from './sim-time';
import { t } from '../../app/i18n';
import { BoardUpload } from './BoardUpload';

const LED_TYPE = 'semiconductor.led';
const MOTOR_TYPE = 'actuator.dc-motor';
const BUZZER_TYPE = 'actuator.buzzer';
const RELAY_TYPES: ReadonlySet<string> = new Set(['electromechanical.relay', 'electromechanical.relay-module']);

/** Mando de cada sensor en tiempo real: propiedad que fija su valor inicial y escala del deslizador. */
interface SensorChannel {
  readonly prop: string;
  readonly unit: string;
  readonly min: number;
  readonly max: number;
  readonly log: boolean;
  /** Parte del componente (sensores con varias magnitudes, como el DHT11). */
  readonly part?: string;
  readonly step?: number;
}

const SENSORS: Readonly<Record<string, readonly SensorChannel[]>> = {
  'sensor.ldr': [{ prop: 'lux', unit: 'lx', min: 1, max: 100_000, log: true }],
  'sensor.ntc': [{ prop: 'temperature', unit: '°C', min: -20, max: 100, log: false }],
  'sensor.lm75': [{ prop: 'temperature', unit: '°C', min: -20, max: 100, log: false }],
  'sensor.ultrasonic': [{ prop: 'distance', unit: 'cm', min: 2, max: 400, log: false, step: 1 }],
  'sensor.dht11': [
    { prop: 'temperature', unit: '°C', min: 0, max: 50, log: false, part: 't', step: 1 },
    { prop: 'humidity', unit: '%', min: 20, max: 90, log: false, part: 'h', step: 1 },
  ],
};

const JOYSTICK_TYPE = 'sensor.joystick';
const PIR_TYPE = 'sensor.pir';
const CONTROL_TYPES: ReadonlySet<string> = new Set(['electromechanical.pushbutton', 'electromechanical.switch-spst', 'passive.potentiometer', 'passive.slide-potentiometer', JOYSTICK_TYPE, PIR_TYPE, ...Object.keys(SENSORS)]);

/** Placa Arduino del circuito, si el componente lo es. */
function boardOf(inst: ComponentInstance): { readonly name: string; readonly flashBytes: number } | null {
  const avr = resolveType(inst.typeId)?.models['avr'];
  if (avr?.kind !== 'mcu') return null;
  const spec = BOARDS[String(avr['board'])];
  return spec ? { name: spec.name, flashBytes: spec.flashBytes } : null;
}

/** Botones y estado de la ejecución en tiempo real, en la barra del panel. */
export function LiveBar({ controls }: { readonly controls: RealtimeControls }) {
  const live = useEditor((s) => s.live);
  const busy = live.status === 'running' || live.status === 'loading';
  return (
    <>
      {busy ? (
        <button type="button" onClick={controls.stop} className="btn bg-red-600 text-white shadow-sm hover:bg-red-700">
          <Square size={14} /> {t('Detener')}
        </button>
      ) : (
        <button type="button" onClick={() => void controls.start()} className="btn bg-emerald-600 text-white shadow-sm hover:bg-emerald-700">
          <Play size={14} /> {t('Ejecutar')}
        </button>
      )}
      <output className="pb-1.5 font-mono text-xs text-slate-500">{liveStatus(live)}</output>
    </>
  );
}

function liveStatus(live: LiveState): string | null {
  if (live.status === 'loading') return 'Preparando…';
  if (live.status === 'error') return t('La ejecución se detuvo.');
  if (live.status !== 'running') return null;
  if (!live.frame) return t('En marcha…');
  const { speed, rate, paused, time } = live.frame;
  if (paused) return `En pausa · t = ${formatSimTime(time)}`;
  const slow = speed > 0 && speed < rate * 0.95 ? t(' (el equipo no llega a la velocidad pedida)') : '';
  return `En marcha · t = ${formatSimTime(time)} · ${formatRate(speed)}${slow}`;
}

type Tab = { readonly kind: 'program' | 'serial'; readonly boardId: string } | { readonly kind: 'controls' } | { readonly kind: 'readings' };

const tabKey = (t: Tab): string => (t.kind === 'program' || t.kind === 'serial' ? `${t.kind}:${t.boardId}` : t.kind);

/** Contenido del panel en modo tiempo real: programa y monitor serie de cada placa, mandos y lecturas. */
export function LiveBody({ controls }: { readonly controls: RealtimeControls }) {
  const components = useEditor((s) => s.history.present.components);
  const live = useEditor((s) => s.live);
  const boards = useMemo(
    () =>
      components.flatMap((c) => {
        const b = boardOf(c);
        return b ? [{ inst: c, ...b }] : [];
      }),
    [components],
  );
  const tabs: Tab[] = [
    ...boards.flatMap((b): Tab[] => [
      { kind: 'program', boardId: b.inst.id },
      { kind: 'serial', boardId: b.inst.id },
    ]),
    { kind: 'controls' },
    { kind: 'readings' },
  ];
  const [selected, setSelected] = useState<string | null>(null);
  const tab = tabs.find((t) => tabKey(t) === selected) ?? tabs[0] ?? { kind: 'controls' };
  const refOf = (id: string): string => components.find((c) => c.id === id)?.ref ?? id;
  const label = (tb: Tab): string => {
    switch (tb.kind) {
      case 'program':
        return t('Programa {0}', { 0: refOf(tb.boardId) });
      case 'serial':
        return t('Monitor serie {0}', { 0: refOf(tb.boardId) });
      case 'controls':
        return t('Mandos');
      default:
        return t('Lecturas');
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      {live.status === 'error' ? <LiveError state={live} /> : null}
      <div role="tablist" aria-label={t('Tiempo real')} className="mb-2 flex flex-wrap gap-1 border-b border-slate-200">
        {tabs.map((t) => {
          const k = tabKey(t);
          const active = tabKey(tab) === k;
          return (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSelected(k)}
              className={`-mb-px rounded-t border px-2 py-1 text-xs ${active ? 'border-slate-200 border-b-white bg-surface font-medium text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
            >
              {label(t)}
            </button>
          );
        })}
      </div>
      <div role="tabpanel" aria-label={label(tab)} className="min-h-0 flex-1">
        {tab.kind === 'program' ? (
          <ProgramTab key={tab.boardId} boardId={tab.boardId} boardRef={refOf(tab.boardId)} flashBytes={boards.find((b) => b.inst.id === tab.boardId)?.flashBytes ?? 32768} />
        ) : null}
        {tab.kind === 'serial' ? <SerialTab boardId={tab.boardId} controls={controls} /> : null}
        {tab.kind === 'controls' ? <ControlsTab controls={controls} /> : null}
        {tab.kind === 'readings' ? <ReadingsTab /> : null}
      </div>
    </div>
  );
}

function LiveError({ state }: { readonly state: Extract<LiveState, { status: 'error' }> }) {
  return (
    <div role="alert" className="mb-2 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-900">
      <p className="font-medium">{state.message}</p>
      {state.diagnostics.length > 0 ? (
        <ul className="mt-1 list-disc pl-5 text-xs">
          {state.diagnostics.map((d) => (
            <li key={`${d.code}:${d.message}`}>{d.message}</li>
          ))}
        </ul>
      ) : null}
      {state.detail ? <pre className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap text-xs text-red-800">{state.detail}</pre> : null}
    </div>
  );
}

function ProgramTab({ boardId, boardRef, flashBytes }: { readonly boardId: string; readonly boardRef: string; readonly flashBytes: number }) {
  const store = useEditorStore();
  const project = useEditor((s) => s.project);
  const setCode = useEditor((s) => s.setCode);
  const program = boardProgram(project, boardId);
  const stale = programIsStale(program);
  const [example, setExample] = useState(ARDUINO_EXAMPLES[0]?.id ?? '');
  const [fileError, setFileError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const chosen = ARDUINO_EXAMPLES.find((e) => e.id === example);
  const compile = useBoardCompile(boardId);
  const compiling = compile?.status === 'compiling';
  // Los errores se refieren al texto que se compiló: si ha cambiado, se ocultan.
  const current = compile?.status === 'done' && compile.sketchHash === textHash(program.sketch);

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    try {
      parseIntelHex(text, flashBytes);
    } catch (err) {
      setFileError(err instanceof HexError ? `${file.name}: ${err.message}` : String(err));
      return;
    }
    setFileError(null);
    setCode(hexFileUnit(boardId, program, file.name, text));
  };

  return (
    <div className="flex h-full min-h-0 gap-3">
      <div className="flex min-h-0 w-64 shrink-0 flex-col gap-2 overflow-y-auto pr-1 text-xs *:shrink-0">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={compiling}
            onClick={() => void compileBoard(store, boardId)}
            className="btn btn-primary flex items-center gap-1 px-2 py-1 text-sm"
            title={t('Compila el código con avr-gcc dentro del navegador y lo carga en la placa')}
          >
            <Hammer size={12} /> {compiling ? t('Compilando…') : t('Compilar')}
          </button>
          {compiling ? <span className="text-slate-500">{STAGE_LABEL[compile.stage]}</span> : null}
        </div>
        <p data-testid="program-status" className={program.hex ? 'text-slate-700' : 'text-amber-800'}>
          {programStatus(program)}
        </p>
        <CompileReport compile={compile} current={current} flashBytes={flashBytes} />
        {stale && !compiling ? (
          <p role="note" className="rounded bg-amber-50 px-2 py-1 text-amber-800">
            {t('Has cambiado el código: la placa sigue ejecutando el programa anterior. Pulsa «Compilar» o inicia la simulación, que compila antes de arrancar.')}
          </p>
        ) : null}
        {fileError ? (
          <p role="alert" className="rounded bg-red-50 px-2 py-1 text-red-800">
            {fileError}
          </p>
        ) : null}
        <div className="flex items-end gap-1">
          <label className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="font-medium text-slate-500">{t('Ejemplo')}</span>
            <select value={example} onChange={(e) => setExample(e.target.value)} className="w-full min-w-0 rounded-md border border-slate-300 bg-surface px-1 py-1 text-sm">
              {ARDUINO_EXAMPLES.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={!chosen}
            onClick={() => {
              if (!chosen) return;
              setFileError(null);
              setCode(exampleUnit(boardId, chosen));
            }}
            className="rounded-md border border-slate-300 bg-surface px-2 py-1 text-sm hover:bg-slate-50"
          >
            {t('Cargar')}
          </button>
        </div>
        {chosen ? (
          <p className="text-slate-500">
            {chosen.summary} {t('Reemplaza el código de')} {boardRef}.
          </p>
        ) : null}
        <div className="flex gap-1">
          <button type="button" onClick={() => fileRef.current?.click()} className="flex items-center gap-1 rounded-md border border-slate-300 bg-surface px-2 py-1 hover:bg-slate-50">
            <Upload size={12} /> {t('Cargar .hex')}
          </button>
          <input ref={fileRef} type="file" accept=".hex,.ihex,text/plain" className="hidden" aria-label={t('Archivo .hex para {0}', { 0: boardRef })} onChange={(e) => void onFile(e)} />
          <button
            type="button"
            onClick={() => downloadText(`${boardRef}.ino`, program.sketch, 'text/plain')}
            className="flex items-center gap-1 rounded-md border border-slate-300 bg-surface px-2 py-1 hover:bg-slate-50"
          >
            <Download size={12} /> {t('Descargar .ino')}
          </button>
        </div>
        <BoardUpload boardId={boardId} boardRef={boardRef} />
        <p className="text-slate-500">
          {t('El código se compila en tu navegador (avr-gcc 7.3.0, núcleo Arduino 1.8.6), sin servidor; la primera vez se descarga el compilador (unos')} {COMPILER_DOWNLOAD_MB} {t('MB) y luego funciona sin conexión. Bibliotecas:')} {AVAILABLE_LIBRARIES}.
        </p>
      </div>
      <div className="min-w-0 flex-1">
        <CodeEditor
          label={t('Código de {0} ({1})', { 0: boardRef, 1: SKETCH_FILE })}
          value={program.sketch}
          diagnostics={current ? editorDiagnostics(compile) : NO_DIAGNOSTICS}
          onChange={(sketch) => setCode(sketchUnit(boardId, boardProgram(store.getState().project, boardId), sketch))}
        />
      </div>
    </div>
  );
}

function SerialTab({ boardId, controls }: { readonly boardId: string; readonly controls: RealtimeControls }) {
  const log = useEditor((s) => s.serialLog[boardId] ?? '');
  const clear = useEditor((s) => s.clearSerial);
  const running = useEditor((s) => s.live.status === 'running');
  const [line, setLine] = useState('');
  const [ending, setEnding] = useState<'' | '\n' | '\r\n'>('\n');
  const outRef = useRef<HTMLPreElement>(null);

  const send = (e: FormEvent) => {
    e.preventDefault();
    if (!running) return;
    controls.sendSerial(boardId, line + ending);
    setLine('');
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-1">
      <pre
        ref={(el) => {
          outRef.current = el;
          if (el) el.scrollTop = el.scrollHeight;
        }}
        aria-label={t('Salida del puerto serie')}
        aria-live="polite"
        data-testid="serial-output"
        className="min-h-0 flex-1 overflow-auto rounded bg-console p-2 font-mono text-xs text-emerald-400"
      >
        {log}
      </pre>
      <form onSubmit={send} className="flex gap-1 text-xs">
        <input
          value={line}
          onChange={(e) => setLine(e.target.value)}
          aria-label={t('Texto para enviar por el puerto serie')}
          placeholder={running ? t('Escribe y pulsa Intro (9600 baudios en los ejemplos)') : t('Pulsa Ejecutar para enviar datos')}
          className="flex-1 rounded-md border border-slate-300 px-2 py-1 font-mono"
        />
        <select value={ending} onChange={(e) => setEnding(e.target.value as '' | '\n' | '\r\n')} aria-label={t('Fin de línea')} className="rounded-md border border-slate-300 bg-surface px-1">
          <option value="">{t('Sin fin de línea')}</option>
          <option value={'\n'}>{t('Nueva línea')}</option>
          <option value={'\r\n'}>{t('NL y CR')}</option>
        </select>
        <button type="submit" disabled={!running} className="rounded-md border border-slate-300 bg-surface px-2 py-1 hover:bg-slate-50 disabled:opacity-50">
          {t('Enviar')}
        </button>
        <button type="button" onClick={() => clear(boardId)} className="rounded-md border border-slate-300 bg-surface px-2 py-1 hover:bg-slate-50">
          {t('Limpiar')}
        </button>
      </form>
    </div>
  );
}

function ControlsTab({ controls }: { readonly controls: RealtimeControls }) {
  const components = useEditor((s) => s.history.present.components);
  const pressed = useEditor((s) => s.pressed);
  const running = useEditor((s) => s.live.status === 'running');
  const items = components.filter((c) => CONTROL_TYPES.has(c.typeId));
  const [switches, setSwitches] = useState<Readonly<Record<string, boolean>>>({});
  const [pots, setPots] = useState<Readonly<Record<string, number>>>({});
  const [sensors, setSensors] = useState<Readonly<Record<string, number>>>({});

  if (items.length === 0) return <p className="text-sm text-slate-500">{t('El circuito no tiene pulsadores, interruptores, potenciómetros ni sensores.')}</p>;
  return (
    <div className="space-y-2 text-sm">
      {!running ? <p className="text-xs text-slate-500">{t('Pulsa Ejecutar para usar los mandos. Durante la ejecución también puedes pulsar los pulsadores en el esquema.')}</p> : null}
      <ul className="flex flex-wrap gap-3">
        {items.map((c) => {
          const channels = SENSORS[c.typeId];
          if (channels) {
            return channels.map((sensor) => {
              const key = sensor.part ? `${c.id}:${sensor.part}` : c.id;
              const initial = typeof c.props[sensor.prop] === 'number' ? c.props[sensor.prop] : resolveType(c.typeId)?.properties.find((p) => p.key === sensor.prop)?.default;
              const value = sensors[key] ?? (typeof initial === 'number' ? initial : sensor.min);
              // Escala logarítmica para la luz: de 1 lx (noche) a 100 000 lx (sol directo).
              const toSlider = (v: number): number => (sensor.log ? Math.log10(Math.max(v, sensor.min)) : v);
              const fromSlider = (v: number): number => (sensor.log ? Math.round(10 ** v) : v);
              return (
                <li key={key}>
                  <label className="flex items-center gap-1.5">
                    <span>{channels.length > 1 ? `${c.ref} ${sensor.unit}` : c.ref}</span>
                    <input
                      type="range"
                      min={toSlider(sensor.min)}
                      max={toSlider(sensor.max)}
                      step={sensor.log ? 0.05 : (sensor.step ?? 0.5)}
                      disabled={!running}
                      value={toSlider(value)}
                      data-sensor={sensor.part ? `${c.ref}:${sensor.part}` : c.ref}
                      onChange={(e) => {
                        const v = fromSlider(Number(e.target.value));
                        setSensors({ ...sensors, [key]: v });
                        controls.setSensor(key, v);
                      }}
                    />
                    <span className="w-20 font-mono text-xs">
                      {sensor.log ? formatEngineering(value, sensor.unit, 3) : `${value.toFixed(sensor.step === 1 ? 0 : 1)} ${sensor.unit}`}
                    </span>
                  </label>
                </li>
              );
            });
          }
          if (c.typeId === 'electromechanical.pushbutton') {
            const down = pressed.has(c.id);
            const release = () => {
              if (down) controls.press(c.id, false);
            };
            return (
              <li key={c.id}>
                <button
                  type="button"
                  disabled={!running}
                  aria-pressed={down}
                  onPointerDown={() => controls.press(c.id, true)}
                  onPointerUp={release}
                  onPointerLeave={release}
                  onKeyDown={(e) => {
                    if ((e.key === ' ' || e.key === 'Enter') && !down) controls.press(c.id, true);
                  }}
                  onKeyUp={(e) => {
                    if (e.key === ' ' || e.key === 'Enter') release();
                  }}
                  className={`rounded border px-3 py-1.5 ${down ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 bg-surface hover:bg-slate-50'} disabled:opacity-50`}
                >
                  {c.ref} {t('(mantener pulsado)')}
                </button>
              </li>
            );
          }
          if (c.typeId === JOYSTICK_TYPE) {
            const axis = (part: 'x' | 'y') => {
              const key = `${c.id}:${part}`;
              const value = pots[key] ?? (typeof c.props[part] === 'number' ? c.props[part] : 50);
              return (
                <label className="flex items-center gap-1.5">
                  {part.toUpperCase()}
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    disabled={!running}
                    value={value}
                    data-axis={`${c.ref}.${part}`}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setPots({ ...pots, [key]: v });
                      controls.setPot(key, v / 100);
                    }}
                  />
                </label>
              );
            };
            const swKey = `${c.id}:sw`;
            const down = pressed.has(swKey);
            return (
              <li key={c.id} className="flex items-center gap-2">
                <span>{c.ref}</span>
                {axis('x')}
                {axis('y')}
                <button
                  type="button"
                  disabled={!running}
                  aria-pressed={down}
                  onPointerDown={() => controls.press(swKey, true)}
                  onPointerUp={() => down && controls.press(swKey, false)}
                  onPointerLeave={() => down && controls.press(swKey, false)}
                  className={`rounded border px-2 py-1 ${down ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 bg-surface hover:bg-slate-50'} disabled:opacity-50`}
                >
                  {t('SW')}
                </button>
              </li>
            );
          }
          if (c.typeId === PIR_TYPE) {
            const motion = switches[c.id] ?? c.props['motion'] === true;
            return (
              <li key={c.id}>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    disabled={!running}
                    checked={motion}
                    onChange={(e) => {
                      setSwitches({ ...switches, [c.id]: e.target.checked });
                      controls.press(c.id, e.target.checked);
                    }}
                  />
                  {c.ref} {t('movimiento')}
                </label>
              </li>
            );
          }
          if (c.typeId === 'electromechanical.switch-spst') {
            const closed = switches[c.id] ?? c.props['closed'] === true;
            return (
              <li key={c.id}>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    disabled={!running}
                    checked={closed}
                    onChange={(e) => {
                      setSwitches({ ...switches, [c.id]: e.target.checked });
                      controls.press(c.id, e.target.checked);
                    }}
                  />
                  {c.ref} {t('cerrado')}
                </label>
              </li>
            );
          }
          const initial = typeof c.props['position'] === 'number' ? c.props['position'] : 50;
          const position = pots[c.id] ?? initial;
          return (
            <li key={c.id}>
              <label className="flex items-center gap-1.5">
                {c.ref}
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  disabled={!running}
                  value={position}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setPots({ ...pots, [c.id]: v });
                    controls.setPot(c.id, v / 100);
                  }}
                />
                <span className="w-10 font-mono text-xs">{position} %</span>
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function ReadingsTab() {
  const live = useEditor((s) => s.live);
  const components = useEditor((s) => s.history.present.components);
  const frame: LiveFrame | null = live.status === 'running' ? live.frame : null;
  if (!frame) return <p className="text-sm text-slate-500">{t('Pulsa Ejecutar para ver los LED y los pines de las placas.')}</p>;
  const leds = components.filter((c) => c.typeId === LED_TYPE);
  const actuators = components.filter((c) => c.typeId === MOTOR_TYPE || c.typeId === BUZZER_TYPE || RELAY_TYPES.has(c.typeId));
  const boards = (frame.circuit.mcus ?? []).map((m) => m.componentId);
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      <LedTable leds={leds} currentOf={(id) => frame.diodeCurrents[id] ?? 0} />
      {actuators.length > 0 ? <ActuatorTable actuators={actuators} valueOf={(id) => frame.indicators[id] ?? 0} /> : null}
      <DeviceTable components={components} devices={frame.devices} />
      <div>
        <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Pines de las placas')}</h3>
        {boards.length === 0 ? <p className="text-xs text-slate-500">{t('Sin placas.')}</p> : null}
        {boards.map((id) => {
          const ref = components.find((c) => c.id === id)?.ref ?? id;
          const pins = Object.entries(frame.pins).filter(([k]) => k.startsWith(`${id}:`));
          return (
            <p key={id} className="font-mono text-xs leading-5">
              <span className="font-semibold">{ref}</span>{' '}
              {pins.map(([k, mode]) => (
                <span
                  key={k}
                  data-pin={`${ref}.${k.slice(id.length + 1)}`}
                  className={`mr-1 inline-block rounded px-1 ${PIN_STYLE[mode] ?? 'bg-surface text-slate-500'}`}
                >
                  {k.slice(id.length + 1)}:{PIN_LABEL[mode] ?? mode}
                </span>
              ))}
            </p>
          );
        })}
      </div>
    </div>
  );
}

const PIN_STYLE: Readonly<Record<string, string>> = { high: 'bg-red-100 text-red-800', low: 'bg-slate-200 text-slate-700' };

const COMPILER_DOWNLOAD_MB = 6;
const AVAILABLE_LIBRARIES = t('Servo, LiquidCrystal_I2C, LiquidCrystal, Wire, SPI, SoftwareSerial, EEPROM, Stepper, DHT y Adafruit_NeoPixel');
const NO_DIAGNOSTICS: readonly CodeDiagnostic[] = [];

function editorDiagnostics(compile: BoardCompile | undefined): readonly CodeDiagnostic[] {
  if (compile?.status !== 'done' || compile.result.ok) return NO_DIAGNOSTICS;
  return compile.result.diagnostics
    .filter((d) => d.line > 0 && d.severity !== 'note')
    .map((d) => ({ line: d.line, column: d.column, severity: d.severity === 'error' ? 'error' : 'warning', message: d.hint ? `${d.hint}\n${d.message}` : d.message }));
}

function percent(used: number, total: number): string {
  return `${Math.round((used / total) * 100)} %`;
}

/** Resultado de la última compilación: memoria usada o lista de errores. */
function CompileReport({ compile, current, flashBytes }: { readonly compile: BoardCompile | undefined; readonly current: boolean; readonly flashBytes: number }) {
  if (!compile || compile.status === 'compiling') return null;
  if (compile.status === 'failed') {
    return (
      <p role="alert" className="rounded bg-red-50 px-2 py-1 text-red-800">
        {t('No se pudo usar el compilador:')} {compile.message}{t('. Hace falta conexión a internet la primera vez.')}
      </p>
    );
  }
  const r = compile.result;
  if (r.ok) {
    // 0,5 KB de la flash del Uno son del cargador de arranque y 2 KB de RAM en total.
    const flash = flashBytes - 512;
    return (
      <p data-testid="compile-result" className="rounded bg-emerald-50 px-2 py-1 text-emerald-800">
        {t('Compilado en')} {(compile.ms / 1000).toFixed(1)} {t('s. Usa')} {r.size.flash.toLocaleString('es')} {t('bytes (')}{percent(r.size.flash, flash)}{t(') de la flash y')} {r.size.ram.toLocaleString('es')} {t('bytes (')}{percent(r.size.ram, 2048)}{t(') de RAM')}
        {r.libraries.length > 0 ? t('; bibliotecas: {0}', { 0: r.libraries.join(', ') }) : ''}.
      </p>
    );
  }
  const errors = r.diagnostics.filter((d) => d.severity === 'error');
  return (
    <div role="alert" data-testid="compile-errors" className="max-h-48 overflow-auto rounded border border-red-300 bg-red-50 px-2 py-1 text-red-900">
      <p className="font-medium">
        {errors.length === 1 ? t('Hay 1 error') : t('Hay {0} errores', { 0: errors.length })}
        {current ? '' : t(' (en una versión anterior del código)')}:
      </p>
      <ul className="mt-1 space-y-1">
        {errors.slice(0, 8).map((d, i) => (
          <li key={`${i}:${d.line}:${d.message}`}>
            {d.line > 0 ? <span className="font-mono font-semibold">{t('Línea')} {d.line}: </span> : null}
            {d.hint ?? d.message}
            {d.hint ? <span className="block font-mono text-[11px] text-red-700">{d.message}</span> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

function programStatus(program: ReturnType<typeof boardProgram>): string {
  if (program.hex === null) return t('Sin programa: escribe el código y pulsa «Compilar», elige un ejemplo o carga un .hex.');
  if (program.origin?.kind === 'example') return t('Programa cargado: ejemplo «{0}».', { 0: program.origin.name });
  if (program.origin?.kind === 'compiled') return t('Programa cargado: compilado del código.');
  return t('Programa cargado: {0}.', { 0: program.origin?.name ?? 'archivo .hex' });
}

function ledState(current: number): string {
  if (current > LED_MAX_CURRENT) return t('¡sobrecorriente! (máx. {0})', { 0: formatEngineering(LED_MAX_CURRENT, 'A') });
  const b = ledBrightness(current);
  return b > 0 ? t('encendido {0} %', { 0: Math.round(b * 100) }) : 'apagado';
}

const PIN_LABEL: Readonly<Record<string, string>> = {
  high: 'ALTO',
  low: 'BAJO',
  input: 'entrada',
  pullup: 'pull-up',
};

/** Estado de un motor (rpm) o un zumbador (suena si recibe su tensión mínima). */
export function actuatorState(inst: ComponentInstance, value: number): string {
  if (inst.typeId === MOTOR_TYPE) return t('{0} rpm', { 0: Math.round(value) });
  if (RELAY_TYPES.has(inst.typeId)) {
    const props = resolveType(inst.typeId)?.properties ?? [];
    const num = (key: string): number => {
      const v = inst.props[key] ?? props.find((p) => p.key === key)?.default;
      return typeof v === 'number' ? v : Number.NaN;
    };
    // Mismo umbral que el modelo: el 75 % de la corriente nominal de la bobina.
    const on = value >= (0.75 * num('coilVoltage')) / num('coilResistance');
    return `${on ? 'activado' : t('en reposo')} (${formatEngineering(value, 'A', 3)})`;
  }
  const def = resolveType(inst.typeId)?.properties.find((p) => p.key === 'minVoltage')?.default;
  const min = typeof inst.props['minVoltage'] === 'number' ? inst.props['minVoltage'] : typeof def === 'number' ? def : 0;
  return value >= min ? t('suena ({0} V)', { 0: value.toFixed(2) }) : t('en silencio ({0} V)', { 0: value.toFixed(2) });
}

/** Resumen del estado de un periférico de Arduino. */
export function deviceSummary(d: DeviceState): string {
  if (d.lines) return d.lines.map((l) => `«${l.trimEnd()}»`).join(' ') + (d.backlight ? '' : t(' (sin luz)'));
  if (d.pixels) return d.pixels.slice(0, 8).join(' ') + (d.pixels.length > 8 ? ' …' : '');
  if (d.coils) return t('{0}° · bobinas {1}', { 0: Math.round(d.angle ?? 0), 1: d.coils.map((on) => (on ? '1' : '0')).join('') });
  if (d.angle !== undefined) return `${Math.round(d.angle)}°`;
  return d.value === undefined ? '' : String(d.value);
}

/** Servos, motores paso a paso, pantallas y tiras de LED controlados por el Arduino. */
function DeviceTable({ components, devices }: { readonly components: readonly ComponentInstance[]; readonly devices: Readonly<Record<string, DeviceState>> }) {
  const rows = components.flatMap((c) => {
    const d = devices[c.id];
    const text = d ? deviceSummary(d) : '';
    return text ? [{ c, text }] : [];
  });
  if (rows.length === 0) return null;
  return (
    <div>
      <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Periféricos')}</h3>
      <table className="w-full font-mono text-xs">
        <tbody>
          {rows.map(({ c, text }) => (
            <tr key={c.id} className="border-b border-slate-100">
              <td className="py-0.5 pr-2 text-slate-600">{c.ref}</td>
              <td className="whitespace-pre py-0.5 text-right" data-device={c.ref}>
                {text}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Tabla de motores y zumbadores. */
export function ActuatorTable({ actuators, valueOf }: { readonly actuators: readonly ComponentInstance[]; readonly valueOf: (componentId: string) => number }) {
  return (
    <div>
      <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Actuadores')}</h3>
      <table className="w-full font-mono text-xs">
        <tbody>
          {actuators.map((c) => (
            <tr key={c.id} className="border-b border-slate-100">
              <td className="py-0.5 pr-2 text-slate-600">{c.ref}</td>
              <td className="py-0.5 text-right" data-actuator={c.ref}>
                {actuatorState(c, valueOf(c.id))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Tabla del estado de cada LED: corriente, brillo y aviso de sobrecorriente. */
export function LedTable({ leds, currentOf }: { readonly leds: readonly ComponentInstance[]; readonly currentOf: (componentId: string) => number }) {
  const get = currentOf;
  return (
    <div>
      <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{t('LED')}</h3>
      {leds.length === 0 ? (
        <p className="text-xs text-slate-500">{t('Sin LED.')}</p>
      ) : (
        <table className="w-full font-mono text-xs">
          <tbody>
            {leds.map((c) => {
              const i = get(c.id);
              const state = ledState(i);
              return (
                <tr key={c.id} className="border-b border-slate-100">
                  <td className="py-0.5 pr-2 text-slate-600">{c.ref}</td>
                  <td className="py-0.5 pr-2 text-right">{formatEngineering(Math.max(0, i), 'A', 3)}</td>
                  <td className={`py-0.5 text-right ${i > LED_MAX_CURRENT ? 'text-red-800' : 'text-slate-900'}`} data-led={c.ref}>
                    {state}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
