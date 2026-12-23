import { HexError, parseIntelHex, type BoardSpec } from '@elab/arduino';
import { Blocks, Bug, Code, Download, Hammer, Maximize2, Upload } from 'lucide-react';
import { useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { examplesFor } from '../../app/board-examples';
import { blocksExamples } from '../../blocks/examples';
import { generateSketch } from '../../blocks/generate';
import { parseBlocks, type BlocksFile } from '../../blocks/state';
import { t } from '../../app/i18n';
import type { CodeDiagnostic } from '../../components/CodeEditor';
import { CodeEditor } from '../../components/LazyCodeEditor';
import { downloadText } from '../../storage';
import { blocksUnit, blocksWouldReplaceCode, leaveBlocksUnit, savedWorkspace } from '../../stores/blocks-program';
import { STAGE_LABEL, compileBoard, useBoardCompile, type BoardCompile } from '../../stores/compile';
import { boardProgram, exampleUnit, hexFileUnit, programIsStale, sketchUnit, sourceFile, textHash, type BoardProgram } from '../../stores/programs';
import { BlocksPane } from './BlocksPane';
import { BoardUpload } from './BoardUpload';
import { DebugPanel } from './DebugPanel';
import { useEditor, useEditorStore } from './editor-context';
import type { RealtimeControls } from './useRealtime';

const NO_BREAKPOINTS: readonly number[] = [];
const SMALL_BUTTON = 'flex items-center gap-1 rounded-md border border-slate-300 bg-surface px-2 py-1 hover:bg-slate-50';

interface TabProps {
  readonly boardId: string;
  readonly boardRef: string;
  readonly board: BoardSpec;
  readonly controls: RealtimeControls;
}

/** Programa de una placa: editor de código con depurador, ejemplos y, en las de Arduino, compilación. */
export function ProgramTab({ boardId, boardRef, board, controls }: TabProps) {
  const store = useEditorStore();
  const project = useEditor((s) => s.project);
  const debugging = useEditor((s) => s.debugging === boardId);
  const frame = useEditor((s) => (s.live.status === 'running' ? s.live.frame : null));
  const breakpoints = useEditor((s) => s.breakpoints[boardId]) ?? NO_BREAKPOINTS;
  const program = boardProgram(project, boardId, board.language);
  const compile = useBoardCompile(boardId);
  // Los errores se refieren al texto que se compiló: si ha cambiado, se ocultan.
  const current = compile?.status === 'done' && compile.sketchHash === textHash(program.sketch);
  const file = useMemo(() => (board.language === 'arduino' ? parseBlocks(program.blocks) : null), [board.language, program.blocks]);
  // El depurador va línea a línea por el código, también si salió de unos bloques.
  const blocks = file?.active && !debugging ? file : null;
  const [expanded, setExpanded] = useState(false);
  const halt = debugging && frame?.halt?.componentId === boardId ? frame.halt : null;

  return (
    <div className="flex h-full min-h-0 gap-3">
      <div className="flex min-h-0 w-64 shrink-0 flex-col gap-2 overflow-y-auto pr-1 text-xs *:shrink-0">
        {debugging ? (
          <DebugPanel boardId={boardId} halt={halt} time={frame?.time ?? null} controls={controls} />
        ) : (
          <ProgramTools boardId={boardId} boardRef={boardRef} board={board} controls={controls} program={program} compile={compile} current={current} blocks={blocks} onExpand={() => setExpanded(true)} />
        )}
      </div>
      <div className="min-w-0 flex-1">
        {blocks ? (
          <BlocksPane boardId={boardId} boardRef={boardRef} board={board} controls={controls} blocks={blocks} sketch={program.sketch} diagnostics={current ? editorDiagnostics(compile) : NO_DIAGNOSTICS} expanded={expanded} onExpanded={setExpanded} />
        ) : (
            <CodeEditor
              label={t('Código de {0} ({1})', { 0: boardRef, 1: sourceFile(board) })}
              language={board.language === 'micropython' ? 'python' : 'cpp'}
              value={program.sketch}
              diagnostics={current ? editorDiagnostics(compile) : NO_DIAGNOSTICS}
              readOnly={debugging}
              debug={{ breakpoints, onBreakpoints: (lines) => controls.setBreakpoints(boardId, lines), line: halt?.line ?? null }}
              onChange={(sketch) => store.getState().setCode(sketchUnit(boardId, boardProgram(store.getState().project, boardId, board.language), sketch))}
            />
        )}
      </div>
    </div>
  );
}

interface ToolsProps extends TabProps {
  readonly program: BoardProgram;
  readonly compile: BoardCompile | undefined;
  readonly current: boolean;
  /** Programa de bloques, si se está programando con ellos. */
  readonly blocks: BlocksFile | null;
  readonly onExpand: () => void;
}

/** Columna de herramientas cuando no se está depurando. */
function ProgramTools(props: ToolsProps) {
  const { boardId, boardRef, board, controls, program, compile, current } = props;
  const store = useEditorStore();
  const live = useEditor((s) => s.live.status);
  const compiling = compile?.status === 'compiling';
  const busy = live === 'running' || live === 'loading';
  const debug = (
    <button
      type="button"
      disabled={compiling || busy}
      onClick={() => void controls.start(boardId)}
      className="btn btn-secondary flex items-center gap-1 px-2 py-1 text-sm"
      title={busy ? t('Detén la simulación para empezar a depurar') : t('Ejecuta el programa paso a paso, con puntos de parada y variables a la vista')}
    >
      <Bug size={12} /> {t('Depurar')}
    </button>
  );
  if (board.language === 'micropython') {
    return (
      <>
        <div className="flex items-center gap-2">{debug}</div>
        <p data-testid="program-status" className="text-slate-700">
          {t('Este programa es main.py: la placa lo ejecuta al arrancar. Si lo cambias, detén la simulación y vuelve a ejecutarla.')}
        </p>
        <ExamplePicker boardRef={boardRef} examples={examplesFor(board)} onLoad={(e) => store.getState().setCode(exampleUnit(boardId, e, board.language))} />
        <div className="flex gap-1">
          <button type="button" onClick={() => downloadText('main.py', program.sketch, 'text/x-python')} className={SMALL_BUTTON}>
            <Download size={12} /> {t('Descargar main.py')}
          </button>
        </div>
        <p className="text-slate-500">
          {t('MicroPython 1.26.1 real, dentro del navegador. Módulos de la placa: machine, neopixel, dht, onewire, ds18x20, lcd_i2c, ssd1306, mpu6050, ds3231, mfrc522 y asyncio. El procesador no se emula, pero cada instrucción tarda casi lo mismo que en la placa.')}{' '}
          {board.wifi
            ? t('El WiFi es una red simulada, sin salida a Internet: con network, socket, requests y umqtt. Mírala en la pestaña WiFi. No hay Bluetooth.')
            : t('Esta placa no tiene WiFi ni Bluetooth.')}
        </p>
      </>
    );
  }
  return <ArduinoTools {...props} current={current} debug={debug} />;
}

function ArduinoTools({ boardId, boardRef, board, program, compile, current, blocks, onExpand, debug }: ToolsProps & { readonly debug: ReactNode }) {
  const store = useEditorStore();
  const setCode = useEditor((s) => s.setCode);
  const [fileError, setFileError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const compiling = compile?.status === 'compiling';
  const attiny = board.mcu === 'attiny85';

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    try {
      parseIntelHex(text, board.flashBytes);
    } catch (err) {
      setFileError(err instanceof HexError ? `${file.name}: ${err.message}` : String(err));
      return;
    }
    setFileError(null);
    setCode(hexFileUnit(boardId, program, file.name, text));
  };

  return (
    <>
        <ModeSwitch boardId={boardId} program={program} blocks={blocks !== null} onBlocks={onExpand} />
        {blocks ? <BlocksTools blocks={blocks} onExpand={onExpand} /> : null}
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
          {debug}
          {compiling ? <span className="text-slate-500">{STAGE_LABEL[compile.stage]}</span> : null}
        </div>
        <p data-testid="program-status" className={program.hex ? 'text-slate-700' : 'text-amber-800'}>
          {programStatus(program, blocks !== null)}
        </p>
        <CompileReport compile={compile} current={current} board={board} />
        {programIsStale(program) && !compiling ? (
          <p role="note" className="rounded bg-amber-50 px-2 py-1 text-amber-800">
            {t('Has cambiado el código: la placa sigue ejecutando el programa anterior. Pulsa «Compilar» o inicia la simulación, que compila antes de arrancar.')}
          </p>
        ) : null}
        {fileError ? (
          <p role="alert" className="rounded bg-red-50 px-2 py-1 text-red-800">
            {fileError}
          </p>
        ) : null}
        {blocks ? (
          <ExamplePicker key="blocks" boardRef={boardRef} examples={blocksExamples(board)} onLoad={(e) => setCode(blocksUnit(boardId, program, e.workspace))} />
        ) : (
          <ExamplePicker
            key="code"
            boardRef={boardRef}
            examples={examplesFor(board)}
            onLoad={(e) => {
              setFileError(null);
              setCode(exampleUnit(boardId, e, board.language, program.blocks));
            }}
          />
        )}
        <div className="flex gap-1">
          <button type="button" onClick={() => fileRef.current?.click()} className={SMALL_BUTTON}>
            <Upload size={12} /> {t('Cargar .hex')}
          </button>
          <input ref={fileRef} type="file" accept=".hex,.ihex,text/plain" className="hidden" aria-label={t('Archivo .hex para {0}', { 0: boardRef })} onChange={(e) => void onFile(e)} />
          <button
            type="button"
            onClick={() => downloadText(`${boardRef}.ino`, program.sketch, 'text/plain')}
            className={SMALL_BUTTON}
          >
            <Download size={12} /> {t('Descargar .ino')}
          </button>
        </div>
        {attiny ? null : <BoardUpload boardId={boardId} boardRef={boardRef} />}
        <p className="text-slate-500">
          {t('El código se compila en tu navegador (avr-gcc 7.3.0, núcleo Arduino 1.8.6), sin servidor; la primera vez se descarga el compilador (unos')} {COMPILER_DOWNLOAD_MB} {t('MB) y luego funciona sin conexión. Bibliotecas:')} {attiny ? 'SoftwareSerial, EEPROM' : AVAILABLE_LIBRARIES}.
        </p>
    </>
  );
}

/** Elige entre escribir el código o hacerlo con bloques, en las placas que se programan en Arduino. */
function ModeSwitch({ boardId, program, blocks, onBlocks }: { readonly boardId: string; readonly program: BoardProgram; readonly blocks: boolean; readonly onBlocks: () => void }) {
  const setCode = useEditor((s) => s.setCode);
  const [asking, setAsking] = useState(false);
  const enter = () => {
    setAsking(false);
    setCode(blocksUnit(boardId, program, savedWorkspace(program)));
    onBlocks();
  };
  const option = (on: boolean) => `flex flex-1 items-center justify-center gap-1 rounded px-2 py-1 font-medium ${on ? 'bg-surface text-blue-800 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`;
  return (
    <>
      <fieldset className="flex gap-0.5 rounded-md bg-slate-100 p-0.5" aria-label={t('Forma de programar')}>
        <button type="button" aria-pressed={!blocks} className={option(!blocks)} onClick={() => (blocks ? setCode(leaveBlocksUnit(boardId, program)) : setAsking(false))}>
          <Code size={12} /> {t('Código')}
        </button>
        <button
          type="button"
          aria-pressed={blocks}
          className={option(blocks)}
          onClick={() => {
            if (blocks) return;
            if (blocksWouldReplaceCode(program)) setAsking(true);
            else enter();
          }}
        >
          <Blocks size={12} /> {t('Bloques')}
        </button>
      </fieldset>
      {asking && !blocks ? (
        <div role="alert" className="rounded bg-amber-50 px-2 py-1 text-amber-800">
          <p>{t('El código escrito a mano no se puede convertir en bloques: los bloques lo sustituirán. Si lo quieres conservar, descárgalo antes.')}</p>
          <div className="mt-1 flex gap-1">
            <button type="button" className={SMALL_BUTTON} onClick={enter}>
              {t('Sustituir el código')}
            </button>
            <button type="button" className={SMALL_BUTTON} onClick={() => setAsking(false)}>
              {t('Cancelar')}
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}

function BlocksTools({ blocks, onExpand }: { readonly blocks: BlocksFile; readonly onExpand: () => void }) {
  const warnings = useMemo(() => generateSketch(blocks.workspace).warnings, [blocks.workspace]);
  return (
    <>
      <button type="button" onClick={onExpand} className={`${SMALL_BUTTON} justify-center`}>
        <Maximize2 size={12} /> {t('Ampliar los bloques')}
      </button>
      {warnings.length > 0 ? (
        <ul role="note" data-testid="blocks-warnings" className="space-y-1 rounded bg-amber-50 px-2 py-1 text-amber-800">
          {warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

interface PickerProps<E> {
  readonly boardRef: string;
  readonly examples: readonly E[];
  readonly onLoad: (example: E) => void;
}

/** Lista de ejemplos de la placa; cargar uno reemplaza su programa. */
function ExamplePicker<E extends { readonly id: string; readonly name: string; readonly summary: string }>({ boardRef, examples, onLoad }: PickerProps<E>) {
  const [example, setExample] = useState(examples[0]?.id ?? '');
  const chosen = examples.find((e) => e.id === example);
  return (
    <>
        <div className="flex items-end gap-1">
          <label className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="font-medium text-slate-500">{t('Ejemplo')}</span>
            <select value={example} onChange={(e) => setExample(e.target.value)} className="w-full min-w-0 rounded-md border border-slate-300 bg-surface px-1 py-1 text-sm">
              {examples.map((ex) => (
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
              if (chosen) onLoad(chosen);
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
    </>
  );
}

const COMPILER_DOWNLOAD_MB = 6;
const AVAILABLE_LIBRARIES = t('Servo, LiquidCrystal_I2C, LiquidCrystal, Wire, SPI, SoftwareSerial, EEPROM, Stepper, DHT, OneWire, DallasTemperature, Keypad, MFRC522, Adafruit_MPU6050, RTClib, Adafruit_NeoPixel, Adafruit_GFX y Adafruit_SSD1306');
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
function CompileReport({ compile, current, board }: { readonly compile: BoardCompile | undefined; readonly current: boolean; readonly board: BoardSpec }) {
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
    // 0,5 KB de la flash del Uno y del Nano son del cargador de arranque.
    const flash = board.flashBytes - (board.mcu === 'attiny85' ? 0 : 512);
    return (
      <p data-testid="compile-result" className="rounded bg-emerald-50 px-2 py-1 text-emerald-800">
        {t('Compilado en')} {(compile.ms / 1000).toFixed(1)} {t('s. Usa')} {r.size.flash.toLocaleString('es')} {t('bytes (')}{percent(r.size.flash, flash)}{t(') de la flash y')} {r.size.ram.toLocaleString('es')} {t('bytes (')}{percent(r.size.ram, board.sramBytes)}{t(') de RAM')}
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

function programStatus(program: BoardProgram, blocks: boolean): string {
  if (program.hex === null && blocks) return t('Sin programa todavía: junta los bloques y pulsa «Compilar» o inicia la simulación.');
  if (program.hex === null) return t('Sin programa: escribe el código y pulsa «Compilar», elige un ejemplo o carga un .hex.');
  if (program.origin?.kind === 'example') return t('Programa cargado: ejemplo «{0}».', { 0: program.origin.name });
  if (program.origin?.kind === 'compiled' && blocks) return t('Programa cargado: compilado de los bloques.');
  if (program.origin?.kind === 'compiled') return t('Programa cargado: compilado del código.');
  return t('Programa cargado: {0}.', { 0: program.origin?.name ?? 'archivo .hex' });
}

