import { BAUD_RATES, emptyChannel, logicCsv, logicVcd, type BoardSpec, type Channel } from '@elab/arduino';
import { formatEngineering } from '@elab/component-sdk';
import { Download, Pause, Play } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { t } from '../../app/i18n';
import { downloadText } from '../../storage';
import { useLogic } from '../../stores/logic';
import { useEditor } from './editor-context';
import { LogicScreen } from './LogicScreen';
import { SPANS, decodeWindow, decodedLines, defaultDecoder, triggeredStart, visibleChannels, type DecoderSettings, type Trigger } from './analysis/logic';
import type { RealtimeControls } from './useRealtime';

const FIELD = 'rounded border border-slate-300 bg-surface px-1 py-0.5';
const BUTTON = 'flex items-center gap-1 rounded-md border border-slate-300 bg-surface px-2 py-1 hover:bg-slate-50 disabled:opacity-50';
const MAX_LINES = 40;

function Field({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <label className="flex items-center gap-1">
      <span className="text-slate-500">{label}</span>
      {children}
    </label>
  );
}

function PinSelect({ label, pins, value, onChange, none }: { readonly label: string; readonly pins: readonly string[]; readonly value: string; readonly onChange: (pin: string) => void; readonly none?: string }) {
  return (
    <Field label={label}>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={FIELD}>
        {none === undefined ? null : <option value="">{none}</option>}
        {pins.map((p) => (
          <option key={p} value={p}>
            {p}
          </option>
        ))}
      </select>
    </Field>
  );
}

/** Protocolo que se decodifica y sus pines. */
function DecoderFields({ pins, value, onChange, baud }: { readonly pins: readonly string[]; readonly value: DecoderSettings; readonly onChange: (d: DecoderSettings) => void; readonly baud: number | null }) {
  const { uart, i2c, spi } = value;
  return (
    <>
      <Field label={t('Decodificar')}>
        <select value={value.protocol} onChange={(e) => onChange({ ...value, protocol: e.target.value as DecoderSettings['protocol'] })} className={FIELD}>
          <option value="none">{t('Nada')}</option>
          <option value="uart">{t('UART (serie)')}</option>
          <option value="i2c">I2C</option>
          <option value="spi">SPI</option>
        </select>
      </Field>
      {value.protocol === 'uart' ? (
        <>
          <PinSelect label={t('Línea')} pins={pins} value={uart.line} onChange={(line) => onChange({ ...value, uart: { ...uart, line } })} />
          <Field label={t('Baudios')}>
            <select value={uart.baud} onChange={(e) => onChange({ ...value, uart: { ...uart, baud: Number(e.target.value) } })} className={FIELD}>
              <option value={0}>{baud !== null && uart.baud === 0 ? t('Automático ({0})', { 0: baud }) : t('Automático')}</option>
              {BAUD_RATES.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </Field>
        </>
      ) : null}
      {value.protocol === 'i2c' ? (
        <>
          <PinSelect label="SDA" pins={pins} value={i2c.sda} onChange={(sda) => onChange({ ...value, i2c: { ...i2c, sda } })} />
          <PinSelect label="SCL" pins={pins} value={i2c.scl} onChange={(scl) => onChange({ ...value, i2c: { ...i2c, scl } })} />
        </>
      ) : null}
      {value.protocol === 'spi' ? (
        <>
          <PinSelect label="SCK" pins={pins} value={spi.sck} onChange={(sck) => onChange({ ...value, spi: { ...spi, sck } })} />
          <PinSelect label="MOSI" pins={pins} value={spi.mosi} none="—" onChange={(mosi) => onChange({ ...value, spi: { ...spi, mosi } })} />
          <PinSelect label="MISO" pins={pins} value={spi.miso} none="—" onChange={(miso) => onChange({ ...value, spi: { ...spi, miso } })} />
          <PinSelect label="CS" pins={pins} value={spi.cs} none="—" onChange={(cs) => onChange({ ...value, spi: { ...spi, cs } })} />
          <Field label={t('Modo')}>
            <select value={spi.mode} onChange={(e) => onChange({ ...value, spi: { ...spi, mode: Number(e.target.value) as 0 | 1 | 2 | 3 } })} className={FIELD}>
              {[0, 1, 2, 3].map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </Field>
        </>
      ) : null}
    </>
  );
}

interface Props {
  readonly boardId: string;
  readonly boardRef: string;
  readonly board: BoardSpec;
  readonly controls: RealtimeControls;
}

/**
 * Analizador lógico: los niveles de los pines de una placa en el tiempo, con disparo,
 * decodificación de UART, I2C y SPI y exportación. Captura mientras la pestaña está abierta.
 */
export function LogicTab({ boardId, boardRef, board, controls }: Props) {
  const running = useEditor((s) => s.live.status === 'running');
  const { trace, version } = useLogic();
  const pins = useMemo(() => Object.keys(board.pins), [board]);
  const [spanIndex, setSpanIndex] = useState(SPANS.indexOf(20e-3));
  const [chosen, setChosen] = useState<readonly string[] | null>(null);
  const [decoder, setDecoder] = useState(() => defaultDecoder(board));
  const [trigger, setTrigger] = useState<Trigger | null>(null);
  const [armedAt, setArmedAt] = useState(0);
  /** Comienzo de la ventana si se ha congelado o movido a mano. */
  const [held, setHeld] = useState<number | null>(null);

  const { captureLogic } = controls;
  useEffect(() => {
    captureLogic(boardId);
    return () => captureLogic(null);
  }, [captureLogic, boardId]);

  const span = SPANS[spanIndex] ?? 20e-3;
  // `version` avisa de que la captura (siempre el mismo objeto) ha crecido.
  const channels = useMemo(() => visibleChannels(board, trace, chosen, decoder), [board, trace, version, chosen, decoder]); // eslint-disable-line react-hooks/exhaustive-deps
  const fired = triggeredStart(trace, trigger, armedAt, span);
  const start = held ?? fired ?? Math.max(0, trace.end - span);
  const decoded = useMemo(() => decodeWindow(trace, decoder, start, span), [trace, version, decoder, start, span]); // eslint-disable-line react-hooks/exhaustive-deps
  const lines = decodedLines(decoded, decoder.protocol);

  const zoom = (step: 1 | -1) => {
    const next = Math.min(SPANS.length - 1, Math.max(0, spanIndex + step));
    // Parado, el centro de la ventana no se mueve.
    if (held !== null) setHeld(Math.max(0, held + (span - (SPANS[next] ?? span)) / 2));
    setSpanIndex(next);
  };
  const toggle = (pin: string) => setChosen(channels.includes(pin) ? channels.filter((p) => p !== pin) : [...channels, pin]);
  const arm = (next: Trigger | null) => {
    setTrigger(next);
    setArmedAt(trace.end);
    setHeld(null);
  };
  const exported = (): (readonly [string, Channel])[] => channels.map((p) => [p, trace.channels.get(p) ?? emptyChannel()]);

  let status = running ? t('Capturando…') : t('Pulsa Ejecutar para capturar.');
  if (held !== null) status = t('Vista parada');
  else if (fired !== null) status = t('Disparado');
  else if (trigger && running) status = t('Esperando disparo…');

  return (
    <div className="flex h-full min-h-0 flex-col gap-1.5 overflow-y-auto text-xs *:shrink-0">
      <div className="flex flex-wrap items-center gap-2">
        {held === null ? (
          <button type="button" onClick={() => setHeld(start)} className={BUTTON} title={t('Congela la vista; la captura sigue')}>
            <Pause size={12} /> {t('Parar vista')}
          </button>
        ) : (
          <button type="button" onClick={() => arm(trigger)} className={BUTTON}>
            <Play size={12} /> {t('Seguir')}
          </button>
        )}
        <Field label={t('Ventana')}>
          <select value={spanIndex} onChange={(e) => setSpanIndex(Number(e.target.value))} className={FIELD}>
            {SPANS.map((s, i) => (
              <option key={s} value={i}>
                {formatEngineering(s, 's')}
              </option>
            ))}
          </select>
        </Field>
        <PinSelect label={t('Disparo')} pins={pins} value={trigger?.pin ?? ''} none={t('Sin disparo')} onChange={(pin) => arm(pin === '' ? null : { pin, edge: trigger?.edge ?? 'falling' })} />
        {trigger ? (
          <>
            <select value={trigger.edge} aria-label={t('Flanco del disparo')} onChange={(e) => arm({ ...trigger, edge: e.target.value === 'rising' ? 'rising' : 'falling' })} className={FIELD}>
              <option value="falling">{t('al bajar')}</option>
              <option value="rising">{t('al subir')}</option>
            </select>
            <button type="button" disabled={fired === null} onClick={() => arm(trigger)} className={BUTTON}>
              {t('Rearmar')}
            </button>
          </>
        ) : null}
        <DecoderFields pins={pins} value={decoder} onChange={setDecoder} baud={decoded.baud} />
        <output data-testid="logic-status" className="text-slate-500">
          {status}
          {trace.overflow ? ` ${t('Hay demasiados cambios: se han perdido algunos.')}` : ''}
        </output>
        <span className="ml-auto flex gap-1">
          <button type="button" disabled={trace.channels.size === 0} onClick={() => downloadText(`${boardRef}-logica.csv`, logicCsv(exported()), 'text/csv')} className={BUTTON}>
            <Download size={12} /> CSV
          </button>
          <button type="button" disabled={trace.channels.size === 0} onClick={() => downloadText(`${boardRef}-logica.vcd`, logicVcd(exported()), 'text/plain')} className={BUTTON} title={t('Para GTKWave, PulseView y otros visores')}>
            <Download size={12} /> VCD
          </button>
        </span>
      </div>
      <fieldset aria-label={t('Canales')} className="flex flex-wrap gap-0.5">
        {pins.map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={channels.includes(p)}
            onClick={() => toggle(p)}
            className={`rounded px-1 font-mono text-[11px] ${channels.includes(p) ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
          >
            {p}
          </button>
        ))}
        {chosen ? (
          <button type="button" onClick={() => setChosen(null)} className="px-1 text-[11px] text-blue-700 underline">
            {t('Los que cambian')}
          </button>
        ) : null}
      </fieldset>
      <LogicScreen trace={trace} version={version} channels={channels} start={start} span={span} annotations={decoded.annotations} protocol={decoder.protocol} onPan={(s) => setHeld(Math.max(0, start + s))} onZoom={zoom} />
      {decoder.protocol === 'none' ? null : (
        <pre data-testid="logic-decoded" className="max-h-28 overflow-auto rounded bg-slate-50 p-1.5 font-mono text-slate-700">
          {lines.length > 0 ? lines.slice(-MAX_LINES).join('\n') : t('Nada que decodificar en la ventana.')}
        </pre>
      )}
    </div>
  );
}
