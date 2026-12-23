import type { DeviceState } from '@elab/arduino';
import { KEYPAD_KEYS } from '@elab/catalog';
import type { ComponentInstance } from '@elab/schema';
import { RotateCcw, RotateCw } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { t } from '../../app/i18n';
import { useEditor } from './editor-context';
import { TOGGLES, TRIP_TEXT, protectionState } from '../../stores/installation';
import type { RealtimeControls } from './useRealtime';

/** Mandos en tiempo real del encoder, el teclado 4×4 y el lector RFID, y resumen del estado de los módulos. */

const BUTTON = 'rounded border px-2 py-1 disabled:opacity-50';
const look = (active: boolean): string => `${BUTTON} ${active ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 bg-surface hover:bg-slate-50'}`;

interface ModuleProps {
  readonly inst: ComponentInstance;
  readonly controls: RealtimeControls;
  readonly running: boolean;
  readonly device: DeviceState | undefined;
}

/** Botón que solo está cerrado mientras se mantiene pulsado, con el puntero o con el teclado. */
function HoldButton({ id, controls, running, label, children }: { readonly id: string; readonly controls: RealtimeControls; readonly running: boolean; readonly label: string; readonly children: ReactNode }) {
  const down = useEditor((s) => s.pressed.has(id));
  const release = () => {
    if (down) controls.press(id, false);
  };
  const isKey = (key: string): boolean => key === ' ' || key === 'Enter';
  return (
    <button
      type="button"
      disabled={!running}
      aria-pressed={down}
      aria-label={label}
      onPointerDown={(e) => {
        // Sigue pulsado hasta soltar, aunque el puntero se salga del botón.
        e.currentTarget.setPointerCapture(e.pointerId);
        controls.press(id, true);
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onBlur={release}
      onKeyDown={(e) => {
        if (isKey(e.key) && !down) controls.press(id, true);
      }}
      onKeyUp={(e) => {
        if (isKey(e.key)) release();
      }}
      className={look(down)}
    >
      {children}
    </button>
  );
}

function EncoderControl({ inst, controls, running, device }: ModuleProps) {
  /** Pasos pedidos desde que empezó la ejecución: el eje puede ir por detrás. */
  const target = useRef(0);
  useEffect(() => {
    if (!running) target.current = 0;
  }, [running]);
  const turn = (steps: number) => {
    target.current += steps;
    controls.setSensor(`${inst.id}:turn`, target.current);
  };
  return (
    <div className="flex items-center gap-1.5">
      <span>{inst.ref}</span>
      <button type="button" disabled={!running} onClick={() => turn(-1)} aria-label={t('Girar {0} un paso a la izquierda', { 0: inst.ref })} className={look(false)}>
        <RotateCcw size={14} />
      </button>
      <span className="w-8 text-center font-mono text-xs" data-encoder={inst.ref}>
        {Math.trunc(device?.turns ?? 0)}
      </span>
      <button type="button" disabled={!running} onClick={() => turn(1)} aria-label={t('Girar {0} un paso a la derecha', { 0: inst.ref })} className={look(false)}>
        <RotateCw size={14} />
      </button>
      <HoldButton id={`${inst.id}:sw`} controls={controls} running={running} label={t('Pulsar el eje de {0}', { 0: inst.ref })}>
        {t('SW')}
      </HoldButton>
    </div>
  );
}

function KeypadControl({ inst, controls, running }: ModuleProps) {
  return (
    <fieldset className="flex items-start gap-1.5">
      <legend className="float-left mr-1.5">{inst.ref}</legend>
      <div className="grid grid-cols-4 gap-1 font-mono">
        {KEYPAD_KEYS.flatMap((keys, row) =>
          keys.map((key, col) => (
            <HoldButton key={key} id={`${inst.id}:${row + 1}-${col + 1}`} controls={controls} running={running} label={t('Tecla {0} de {1}', { 0: key, 1: inst.ref })}>
              {key}
            </HoldButton>
          )),
        )}
      </div>
    </fieldset>
  );
}

const CARDS = [t('Nada'), t('Tarjeta'), t('Llavero')] as const;

function RfidControl({ inst, controls, running, device }: ModuleProps) {
  return (
    <fieldset className="flex items-center gap-1.5">
      <legend className="float-left mr-1.5">{t('{0}, delante del lector', { 0: inst.ref })}</legend>
      {CARDS.map((name, card) => (
        <button key={name} type="button" disabled={!running} aria-pressed={device?.card === card} onClick={() => controls.setSensor(`${inst.id}:card`, card)} className={look(device?.card === card)}>
          {name}
        </button>
      ))}
    </fieldset>
  );
}

/** Apagador, interruptor o clavija de una instalación: se queda como se deje, y dice si se disparó. */
function ToggleControl({ inst, controls, running, device }: ModuleProps) {
  const closed = device?.closed ?? false;
  const trip = device?.protection?.trip ?? null;
  return (
    <label className="flex items-center gap-1.5">
      <input type="checkbox" disabled={!running || device === undefined} checked={closed} onChange={(e) => controls.press(inst.id, e.target.checked)} />
      {inst.ref} {TOGGLES[inst.typeId]}
      {trip ? <span className="rounded bg-red-100 px-1 text-xs text-red-800">{TRIP_TEXT[trip]}</span> : null}
    </label>
  );
}

function StationControl({ inst, controls, running }: ModuleProps) {
  const stop = String(inst.props['contact'] ?? '').includes('NC');
  return (
    <HoldButton id={inst.id} controls={controls} running={running} label={stop ? t('Botón de paro {0}', { 0: inst.ref }) : t('Botón de arranque {0}', { 0: inst.ref })}>
      {inst.ref} {stop ? t('paro') : t('arranque')}
    </HoldButton>
  );
}

function ResetControl({ inst, controls, running, device }: ModuleProps) {
  const trip = device?.protection?.trip ?? null;
  return (
    <div className="flex items-center gap-1.5">
      <HoldButton id={inst.id} controls={controls} running={running} label={t('Rearmar {0}', { 0: inst.ref })}>
        {t('Rearmar {0}', { 0: inst.ref })}
      </HoldButton>
      {trip ? <span className="rounded bg-red-100 px-1 text-xs text-red-800">{TRIP_TEXT[trip]}</span> : null}
    </div>
  );
}

const MODULE_CONTROLS: Readonly<Record<string, (props: ModuleProps) => ReactNode>> = {
  ...Object.fromEntries(Object.keys(TOGGLES).map((typeId) => [typeId, ToggleControl])),
  'wiring.push-button': StationControl,
  'wiring.overload': ResetControl,
  'sensor.rotary-encoder': EncoderControl,
  'electromechanical.keypad-4x4': KeypadControl,
  'sensor.rfid-rc522': RfidControl,
};

export const MODULE_CONTROL_TYPES = Object.keys(MODULE_CONTROLS);

/** Mando propio de una pieza, o null si no tiene. */
export function ModuleControl({ inst, controls, running }: Omit<ModuleProps, 'device'>) {
  const device = useEditor((s) => (s.live.status === 'running' ? s.live.frame?.devices[inst.id] : undefined));
  const Control = MODULE_CONTROLS[inst.typeId];
  return Control ? <Control inst={inst} controls={controls} running={running} device={device} /> : null;
}

const FAULT_TEXT: Readonly<Record<NonNullable<DeviceState['fault']>, string>> = {
  'no-pullup': t('no responde: falta la resistencia de 4,7 kΩ entre DQ y VDD'),
  'no-power': t('sin alimentación'),
  overvoltage: t('no responde: es de 3,3 V y recibe más (se estropearía)'),
};

const BRIDGE_TEXT: Readonly<Record<NonNullable<DeviceState['bridges']>[number], string>> = {
  forward: t('adelante'),
  reverse: t('atrás'),
  brake: t('freno'),
  off: t('suelto'),
};

/** Resumen de un módulo, o null si el estado no es de ninguno de ellos. */
export function moduleSummary(d: DeviceState): string | null {
  const protection = protectionState(d);
  if (protection !== null) return protection;
  if (d.fault) return FAULT_TEXT[d.fault];
  if (d.bridges) return d.bridges.map((b, i) => `${i === 0 ? 'A' : 'B'}: ${BRIDGE_TEXT[b]}`).join(' · ');
  if (d.outputs) return t('QA…QH: {0}', { 0: d.outputs.map((on) => (on ? '1' : '0')).join('') });
  if (d.turns !== undefined) return t('posición {0}', { 0: Math.trunc(d.turns) });
  if (d.tilt) return `X ${d.tilt.roll.toFixed(1)}° · Y ${d.tilt.pitch.toFixed(1)}°`;
  if (d.clock !== undefined) return d.clock ?? t('sin poner en hora');
  if (d.card !== undefined) return CARDS[d.card] ?? '';
  return null;
}
