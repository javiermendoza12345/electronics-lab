import { PROCESSES, bitAddress, type ProcessDefinition, type ProcessInput } from '@elab/plc';
import type { PlcFrame } from '../../simulation';
import { usePlc } from './plc-context';
import { t } from '../../app/i18n';

const bitOn = (mask: number | undefined, i: number): boolean => mask !== undefined && ((mask >> i) & 1) === 1;

/** Proceso visual, mandos del operador y estado de las E/S del PLC. */
export function ProcessPanel({ frame, operate }: { readonly frame: PlcFrame | null; readonly operate: (bit: number, on: boolean) => void }) {
  const processId = usePlc((s) => s.plc.process);
  const operator = usePlc((s) => s.operator);
  const def = processId === 'none' ? undefined : PROCESSES.get(processId);
  return (
    <div className="space-y-3">
      {def ? (
        <>
          <p className="text-xs text-slate-600">{t(def.description)}</p>
          <ProcessView def={def} frame={frame} />
          <Controls def={def} operator={operator} operate={operate} />
        </>
      ) : (
        <FreeInputs operator={operator} operate={operate} />
      )}
      <IoTable def={def} frame={frame} />
    </div>
  );
}

function Controls({ def, operator, operate }: { readonly def: ProcessDefinition; readonly operator: ReadonlySet<number>; readonly operate: (bit: number, on: boolean) => void }) {
  const manual = def.inputs.filter((i) => i.kind !== 'sensor' && i.kind !== 'analog');
  return (
    <fieldset className="flex min-w-0 flex-wrap gap-2" aria-label={t('Mandos del operador')}>
      {manual.map((i) => (
        <OperatorControl key={i.address} input={i} on={operator.has(i.index)} operate={operate} />
      ))}
    </fieldset>
  );
}

/** Pulsador (se mantiene mientras se pulsa) o interruptor (cambia con cada clic). */
function OperatorControl({ input, on, operate }: { readonly input: ProcessInput; readonly on: boolean; readonly operate: (bit: number, on: boolean) => void }) {
  const latching = input.kind === 'switch' || input.kind === 'switch-nc';
  const color = /paro|térmico/i.test(input.label) ? 'bg-red-600 hover:bg-red-700' : 'bg-emerald-600 hover:bg-emerald-700';
  if (latching) {
    return (
      <button type="button" role="switch" aria-checked={on} aria-label={`${t(input.label)} (${input.address})`} onClick={() => operate(input.index, !on)} className={`rounded border px-2 py-1 text-xs font-medium ${on ? 'border-amber-500 bg-amber-100 text-amber-900' : 'border-slate-300 bg-surface text-slate-700'}`}>
        {t(input.label)}: {on ? t('activado') : t('reposo')}
      </button>
    );
  }
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={`${t(input.label)} (${input.address})`}
      onPointerDown={(e) => {
        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
        operate(input.index, true);
      }}
      onPointerUp={() => operate(input.index, false)}
      onPointerCancel={() => operate(input.index, false)}
      onKeyDown={(e) => {
        if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) operate(input.index, true);
      }}
      onKeyUp={(e) => {
        if (e.key === ' ' || e.key === 'Enter') operate(input.index, false);
      }}
      className={`rounded-full px-3 py-1.5 text-xs font-semibold text-white shadow ${color} ${on ? 'ring-4 ring-blue-300' : ''}`}
    >
      {t(input.label)}
    </button>
  );
}

/** Sin proceso: un interruptor por entrada %IX0.0 … %IX0.7. */
function FreeInputs({ operator, operate }: { readonly operator: ReadonlySet<number>; readonly operate: (bit: number, on: boolean) => void }) {
  return (
    <fieldset className="flex min-w-0 flex-wrap gap-1.5" aria-label={t('Entradas manuales')}>
      {Array.from({ length: 8 }, (_, i) => (
        <button key={i} type="button" role="switch" aria-checked={operator.has(i)} aria-label={t('Entrada {0}', { 0: bitAddress('I', i) })} onClick={() => operate(i, !operator.has(i))} className={`rounded border px-1.5 py-0.5 font-mono text-[11px] ${operator.has(i) ? 'border-emerald-600 bg-emerald-100' : 'border-slate-300 bg-surface'}`}>
          {bitAddress('I', i)}
        </button>
      ))}
    </fieldset>
  );
}

function IoTable({ def, frame }: { readonly def: ProcessDefinition | undefined; readonly frame: PlcFrame | null }) {
  const inputs = def ? def.inputs.filter((i) => i.kind !== 'analog') : Array.from({ length: 8 }, (_, i) => ({ address: bitAddress('I', i), index: i, label: '' }));
  const outputs = def ? def.outputs : Array.from({ length: 8 }, (_, i) => ({ address: bitAddress('Q', i), index: i, label: '' }));
  return (
    <div className="grid grid-cols-2 gap-3 text-xs">
      <IoList title={t('Entradas')} rows={inputs.map((i) => ({ address: i.address, label: t(i.label), on: bitOn(frame?.inputs, i.index) }))} running={frame !== null} />
      <IoList title={t('Salidas')} rows={outputs.map((o) => ({ address: o.address, label: t(o.label), on: bitOn(frame?.outputs, o.index) }))} running={frame !== null} />
    </div>
  );
}

function IoList({ title, rows, running }: { readonly title: string; readonly rows: readonly { address: string; label: string; on: boolean }[]; readonly running: boolean }) {
  return (
    <div>
      <h3 className="mb-1 font-semibold uppercase tracking-wide text-slate-500">{title}</h3>
      <ul className="space-y-0.5">
        {rows.map((r) => (
          <li key={r.address} className="flex items-center gap-1.5" data-io={r.address} data-on={running ? String(r.on) : undefined}>
            <span className={`inline-block h-2.5 w-2.5 rounded-full border ${r.on ? 'border-emerald-700 bg-emerald-500' : 'border-slate-400 bg-slate-100'}`} aria-hidden="true" />
            <span className="font-mono">{r.address}</span>
            <span className="truncate text-slate-600">{r.label}</span>
            <span className="sr-only">{r.on ? t('activa') : t('inactiva')}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---- Dibujos de los procesos ----

function ProcessView({ def, frame }: { readonly def: ProcessDefinition; readonly frame: PlcFrame | null }) {
  const out = (i: number) => bitOn(frame?.outputs, i);
  const state = frame?.process ?? {};
  if (def.id === 'start-stop') return <MotorView running={out(0)} green={out(1)} red={out(2)} speed={state['speed'] ?? 0} angle={state['angle'] ?? 0} />;
  if (def.id === 'traffic-light') return <TrafficView red={out(0)} amber={out(1)} green={out(2)} walkRed={out(3)} walkGreen={out(4)} conflicts={state['conflicts'] ?? 0} />;
  if (def.id === 'conveyor') return <ConveyorView state={state} motor={out(0)} arm={out(1)} batch={out(2)} />;
  if (def.id === 'elevator') return <ElevatorView position={state['position'] ?? 0} door={state['door'] ?? 0} up={out(0)} down={out(1)} faults={state['faults'] ?? 0} />;
  return <TankView level={state['level'] ?? 0.1} pump={out(0)} valve={out(1)} alarm={out(2)} overflow={state['overflow'] ?? 0} consumer={(state['consumer'] ?? 0) > 0} />;
}

function Lamp({ cx, cy, r, on, color, label }: { readonly cx: number; readonly cy: number; readonly r: number; readonly on: boolean; readonly color: string; readonly label: string }) {
  return (
    <g data-lamp={label} data-on={String(on)}>
      <circle cx={cx} cy={cy} r={r} fill={on ? color : '#1e293b'} stroke="#0f172a" strokeWidth={1.5} opacity={on ? 1 : 0.85} />
      {on ? <circle cx={cx} cy={cy} r={r + 5} fill={color} opacity={0.25} /> : null}
    </g>
  );
}

function MotorView({ running, green, red, speed, angle }: { readonly running: boolean; readonly green: boolean; readonly red: boolean; readonly speed: number; readonly angle: number }) {
  return (
    <svg viewBox="0 0 260 130" className="paper w-full rounded-md border border-slate-200 bg-slate-50" role="img" aria-label={t('Motor {0}; contactor KM1 {1}', { 0: speed > 0.01 ? `girando al ${Math.round(speed * 100)} %` : 'parado', 1: running ? 'cerrado' : 'abierto' })}>
      <text x="10" y="18" fontSize="11" fill="#334155">
        {t('KM1')}
      </text>
      <rect x="10" y="24" width="40" height="30" rx="3" fill={running ? '#bbf7d0' : '#e2e8f0'} stroke="#334155" />
      <text x="30" y="44" textAnchor="middle" fontSize="10" fill="#0f172a">
        {running ? 'ON' : 'OFF'}
      </text>
      <path d="M50 39H95" stroke="#334155" strokeWidth={2} />
      <circle cx="140" cy="65" r="42" fill="#cbd5e1" stroke="#334155" strokeWidth={2} />
      <g transform={`rotate(${angle} 140 65)`}>
        {[0, 120, 240].map((a) => (
          <path key={a} d="M140 65L140 31Q152 40 146 62Z" fill="#475569" transform={`rotate(${a} 140 65)`} />
        ))}
      </g>
      <circle cx="140" cy="65" r="5" fill="#0f172a" />
      <text x="140" y="124" textAnchor="middle" fontSize="11" fill="#334155">
        M1 · {Math.round(speed * 1500)} {t('rpm')}
      </text>
      <Lamp cx={220} cy={40} r={11} on={green} color="#22c55e" label={t('marcha')} />
      <Lamp cx={220} cy={90} r={11} on={red} color="#ef4444" label={t('avería')} />
      <text x="238" y="44" fontSize="9" fill="#334155">
        H1
      </text>
      <text x="238" y="94" fontSize="9" fill="#334155">
        H2
      </text>
    </svg>
  );
}

interface TrafficProps {
  readonly red: boolean;
  readonly amber: boolean;
  readonly green: boolean;
  readonly walkRed: boolean;
  readonly walkGreen: boolean;
  readonly conflicts: number;
}

function TrafficView({ red, amber, green, walkRed, walkGreen, conflicts }: TrafficProps) {
  return (
    <div>
      <svg viewBox="0 0 260 150" className="paper w-full rounded-md border border-slate-200 bg-slate-50" role="img" aria-label={t('Semáforo de vehículos y de peatones')}>
        <rect x="50" y="10" width="50" height="130" rx="8" fill="#0f172a" />
        <Lamp cx={75} cy={35} r={15} on={red} color="#ef4444" label={t('rojo')} />
        <Lamp cx={75} cy={75} r={15} on={amber} color="#f59e0b" label={t('ámbar')} />
        <Lamp cx={75} cy={115} r={15} on={green} color="#22c55e" label={t('verde')} />
        <text x="75" y="148" textAnchor="middle" fontSize="9" fill="#334155">
          {t('Vehículos')}
        </text>
        <rect x="160" y="30" width="44" height="90" rx="8" fill="#0f172a" />
        <Lamp cx={182} cy={55} r={14} on={walkRed} color="#ef4444" label={t('peatones rojo')} />
        <Lamp cx={182} cy={95} r={14} on={walkGreen} color="#22c55e" label={t('peatones verde')} />
        <text x="182" y="135" textAnchor="middle" fontSize="9" fill="#334155">
          {t('Peatones')}
        </text>
      </svg>
      {conflicts > 0 ? (
        <p role="alert" className="mt-1 rounded bg-red-50 px-2 py-1 text-xs text-red-800">
          {t('¡Peligro! Verde para vehículos y peatones a la vez durante')} {conflicts} {t('ciclos.')}
        </p>
      ) : null}
    </div>
  );
}

interface TankProps {
  readonly level: number;
  readonly pump: boolean;
  readonly valve: boolean;
  readonly alarm: boolean;
  readonly overflow: number;
  readonly consumer: boolean;
}

function TankView({ level, pump, valve, alarm, overflow, consumer }: TankProps) {
  const top = 20;
  const height = 100;
  const fill = height * level;
  return (
    <div>
      <svg viewBox="0 0 260 150" className="paper w-full rounded-md border border-slate-200 bg-slate-50" role="img" aria-label={t('Depósito al {0} %', { 0: Math.round(level * 100) })}>
        <rect x="90" y={top} width="80" height={height} fill="#fff" stroke="#334155" strokeWidth={2} />
        <rect x="91" y={top + height - fill} width="78" height={fill} fill="#60a5fa" />
        {[
          { l: 0.8, label: t('Nivel alto') },
          { l: 0.2, label: t('Nivel bajo') },
        ].map(({ l, label }) => (
          <g key={label}>
            <path d={`M170 ${top + height * (1 - l)}H184`} stroke="#334155" />
            <text x="186" y={top + height * (1 - l) + 3} fontSize="9" fill="#334155">
              {label}
            </text>
          </g>
        ))}
        <text x="130" y={top + height / 2} textAnchor="middle" fontSize="13" fontWeight="600" fill="#0f172a">
          {Math.round(level * 100)} %
        </text>
        <path d={`M20 30H60V${top + 10}H90`} stroke={pump ? '#2563eb' : '#94a3b8'} strokeWidth={4} fill="none" />
        <circle cx="40" cy="30" r="12" fill={pump ? '#bfdbfe' : '#e2e8f0'} stroke="#334155" />
        <text x="40" y="34" textAnchor="middle" fontSize="9">
          M
        </text>
        <text x="40" y="55" textAnchor="middle" fontSize="9" fill="#334155">
          {t('Bomba')}
        </text>
        <path d={`M130 ${top + height}V138H230`} stroke={valve || consumer ? '#2563eb' : '#94a3b8'} strokeWidth={4} fill="none" />
        <path d="M160 131L172 145V131L160 145Z" fill={valve ? '#2563eb' : '#e2e8f0'} stroke="#334155" />
        <text x="190" y="128" fontSize="9" fill="#334155">
          {t('Vaciado')}
        </text>
        <Lamp cx={235} cy={25} r={9} on={alarm} color="#ef4444" label={t('alarma')} />
      </svg>
      {overflow > 0 ? (
        <p role="alert" className="mt-1 rounded bg-red-50 px-2 py-1 text-xs text-red-800">
          {t('El depósito se ha desbordado (')}{Math.round(overflow)} {t('l derramados).')}
        </p>
      ) : null}
    </div>
  );
}

interface ConveyorProps {
  readonly state: Readonly<Record<string, number>>;
  readonly motor: boolean;
  readonly arm: boolean;
  readonly batch: boolean;
}

/** Banda de x = 30 a x = 210: la posición 0–1 de cada caja se dibuja a lo largo de ella. */
function ConveyorView({ state, motor, arm, batch }: ConveyorProps) {
  const x0 = 30;
  const length = 180;
  const boxes = Object.entries(state).filter(([k, v]) => k.startsWith('box') && v >= 0);
  const offset = state['offset'] ?? 0;
  const delivered = state['delivered'] ?? 0;
  const fallen = state['fallen'] ?? 0;
  const progress = state['arm'] ?? 0;
  return (
    <div>
      <svg viewBox="0 0 260 130" className="paper w-full rounded-md border border-slate-200 bg-slate-50" role="img" aria-label={t('Banda {0}; {1} cajas recogidas', { 0: motor ? 'en marcha' : 'parada', 1: delivered })}>
        <rect x={x0 - 8} y="78" width={length + 16} height="14" rx="7" fill="#334155" />
        {Array.from({ length: 12 }, (_, i) => {
          const x = x0 + ((i / 12 + offset) % 1) * length;
          return <path key={i} d={`M${x} 80V90`} stroke="#94a3b8" strokeWidth={2} />;
        })}
        <circle cx={x0 - 1} cy="85" r="6" fill={motor ? '#22c55e' : '#64748b'} stroke="#0f172a" />
        <text x={x0 - 1} y="110" textAnchor="middle" fontSize="9" fill="#334155">
          M
        </text>
        {boxes.map(([k, pos]) => (
          <rect key={k} data-box={k} x={x0 + pos * length - 10} y="58" width="20" height="20" rx="2" fill="#d97706" stroke="#78350f" />
        ))}
        <path d={`M${x0 + length * 0.95} 98V104`} stroke="#2563eb" strokeWidth={2} />
        <text x={x0 + length * 0.95} y="114" textAnchor="middle" fontSize="8" fill="#334155">
          {t('Sensor')}
        </text>
        <g transform={`translate(${x0 + length} 20)`}>
          <path d="M0 0H20V8" stroke="#475569" strokeWidth={4} fill="none" />
          <path d={`M20 8V${16 + (arm ? 18 : 0) * (0.5 + progress / 2)}`} stroke={arm ? '#2563eb' : '#94a3b8'} strokeWidth={3} />
          <text x="10" y="-6" textAnchor="middle" fontSize="8" fill="#334155">
            {t('Brazo')}
          </text>
        </g>
        <text x="10" y="18" fontSize="10" fill="#0f172a">
          {t('Recogidas:')} {delivered}
        </text>
        <Lamp cx={120} cy={22} r={8} on={batch} color="#f59e0b" label={t('lote completo')} />
        <text x="132" y="26" fontSize="9" fill="#334155">
          {t('Lote')}
        </text>
      </svg>
      {fallen > 0 ? (
        <p role="alert" className="mt-1 rounded bg-red-50 px-2 py-1 text-xs text-red-800">
          {t('Se han caído')} {fallen} {t('cajas por el final de la banda.')}
        </p>
      ) : null}
    </div>
  );
}

interface ElevatorProps {
  readonly position: number;
  readonly door: number;
  readonly up: boolean;
  readonly down: boolean;
  readonly faults: number;
}

/** Hueco de tres pisos: el piso 0 abajo. */
function ElevatorView({ position, door, up, down, faults }: ElevatorProps) {
  const floorY = (f: number) => 120 - f * 45;
  const cabin = floorY(position);
  return (
    <div>
      <svg viewBox="0 0 260 140" className="paper w-full rounded-md border border-slate-200 bg-slate-50" role="img" aria-label={t('Cabina en el piso {0}', { 0: position.toLocaleString('es', { maximumFractionDigits: 1 }) })}>
        <rect x="100" y="8" width="60" height="124" fill="#e2e8f0" stroke="#334155" />
        {[0, 1, 2].map((f) => (
          <g key={f}>
            <path d={`M60 ${floorY(f) + 10}H100`} stroke="#334155" strokeWidth={2} />
            <text x="62" y={floorY(f) + 4} fontSize="10" fill="#334155">
              {t('Piso')} {f}
            </text>
          </g>
        ))}
        <g data-cabin={position.toFixed(2)}>
          <rect x="106" y={cabin - 26} width="48" height="36" fill="#93c5fd" stroke="#1e3a8a" strokeWidth={1.5} />
          <rect x={130 - 22 * (1 - door)} y={cabin - 22} width={22 * (1 - door)} height="30" fill="#64748b" />
          <rect x="130" y={cabin - 22} width={22 * (1 - door)} height="30" fill="#64748b" />
        </g>
        <text x="200" y="40" fontSize="11" fill={up ? '#15803d' : '#94a3b8'}>
          {t('▲ Subir')}
        </text>
        <text x="200" y="100" fontSize="11" fill={down ? '#15803d' : '#94a3b8'}>
          {t('▼ Bajar')}
        </text>
      </svg>
      {faults > 0 ? (
        <p role="alert" className="mt-1 rounded bg-red-50 px-2 py-1 text-xs text-red-800">
          {t('¡Peligro!')} {faults} {t('ciclos con maniobras prohibidas (subir y bajar a la vez, moverse con la puerta abierta o salirse del hueco).')}
        </p>
      ) : null}
    </div>
  );
}
