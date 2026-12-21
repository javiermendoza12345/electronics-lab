import type { DebugCommand, DebugVariable } from '@elab/arduino';
import { ArrowDownToLine, ArrowRightToLine, ArrowUpFromLine, Pause, Play, Square } from 'lucide-react';
import { useState } from 'react';
import { t } from '../../app/i18n';
import type { LiveFrame } from '../../stores/editor-store';
import { formatSimTime } from './sim-time';
import type { RealtimeControls } from './useRealtime';

type Halt = NonNullable<LiveFrame['halt']>;

const STEPS: readonly { readonly command: DebugCommand; readonly label: string; readonly title: string; readonly Icon: typeof Play }[] = [
  { command: 'over', label: t('Línea siguiente'), title: t('Ejecuta la línea entera, incluidas las funciones a las que llama'), Icon: ArrowRightToLine },
  { command: 'into', label: t('Entrar'), title: t('Avanza una línea y, si llama a una función del programa, entra en ella'), Icon: ArrowDownToLine },
  { command: 'out', label: t('Salir'), title: t('Sigue hasta terminar la función actual'), Icon: ArrowUpFromLine },
];

const BUTTON = 'flex items-center gap-1 rounded-md border border-slate-300 bg-surface px-2 py-1 hover:bg-slate-50 disabled:opacity-50';

const variableKey = (scope: string, name: string): string => `${scope}:${name}`;

/** Variables que han cambiado desde la parada anterior: se resaltan. */
function useChanged(halt: Halt | null): ReadonlySet<string> {
  const [seen, setSeen] = useState<{ readonly signature: string; readonly values: ReadonlyMap<string, string | null>; readonly changed: ReadonlySet<string> }>({ signature: '', values: new Map(), changed: new Set() });
  // Cada fotograma trae un objeto nuevo con lo mismo: solo cuenta si cambió su contenido.
  const signature = halt ? JSON.stringify([halt.line, halt.locals, halt.globals]) : seen.signature;
  if (halt && signature !== seen.signature) {
    const fn = halt.stack[0]?.name ?? '';
    const values = new Map([...halt.locals.map((v) => [variableKey(fn, v.name), v.value] as const), ...halt.globals.map((v) => [variableKey('', v.name), v.value] as const)]);
    setSeen({ signature, values, changed: new Set([...values].filter(([k, v]) => seen.values.has(k) && seen.values.get(k) !== v).map(([k]) => k)) });
  }
  return seen.changed;
}

function Variables({ title, scope, list, changed }: { readonly title: string; readonly scope: string; readonly list: readonly DebugVariable[]; readonly changed: ReadonlySet<string> }) {
  if (list.length === 0) return null;
  return (
    <section>
      <h4 className="font-semibold text-slate-500">{title}</h4>
      <table className="w-full font-mono">
        <tbody>
          {list.map((v) => (
            <tr key={v.name} className="border-b border-slate-100 align-top" title={v.type}>
              <td className="py-0.5 pr-2 text-slate-600">{v.name}</td>
              <td data-variable={v.name} className={`break-all py-0.5 text-right ${changed.has(variableKey(scope, v.name)) ? 'font-semibold text-red-700' : 'text-slate-800'}`}>
                {v.value ?? <span className="text-slate-400">{t('no disponible')}</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** Mandos del depurador, dónde está detenido el programa, sus variables y la pila de llamadas. */
export function DebugPanel({ boardId, halt, time, controls }: { readonly boardId: string; readonly halt: Halt | null; readonly time: number | null; readonly controls: RealtimeControls }) {
  const changed = useChanged(halt);
  const send = (command: DebugCommand) => controls.debug(boardId, command);
  return (
    <div className="flex flex-col gap-2" data-testid="debug-panel">
      <fieldset aria-label={t('Mandos del depurador')} className="flex flex-wrap gap-1">
        {halt ? (
          <button type="button" onClick={() => send('continue')} title={t('Sigue hasta el próximo punto de parada')} className={BUTTON}>
            <Play size={12} /> {t('Continuar')}
          </button>
        ) : (
          <button type="button" onClick={() => send('pause')} title={t('Se detiene en la próxima línea que ejecute')} className={BUTTON}>
            <Pause size={12} /> {t('Pausar')}
          </button>
        )}
        {STEPS.map(({ command, label, title, Icon }) => (
          <button key={command} type="button" disabled={!halt} onClick={() => send(command)} title={title} className={BUTTON}>
            <Icon size={12} /> {label}
          </button>
        ))}
        <button type="button" onClick={controls.stop} className={BUTTON}>
          <Square size={12} /> {t('Terminar')}
        </button>
      </fieldset>
      <output data-testid="debug-state" className={`block rounded px-2 py-1 ${halt ? 'bg-amber-50 text-amber-900' : 'bg-slate-100 text-slate-600'}`}>
        {halt ? t('Detenido en la línea {0}, antes de ejecutarla (t = {1}).', { 0: halt.line, 1: formatSimTime(time ?? 0) }) : t('En marcha. Haz clic en el margen, junto al número de línea, para poner un punto de parada.')}
      </output>
      {halt ? (
        <>
          <Variables title={t('Variables de {0}', { 0: halt.stack[0]?.name ?? '' })} scope={halt.stack[0]?.name ?? ''} list={halt.locals} changed={changed} />
          <Variables title={t('Variables globales')} scope="" list={halt.globals} changed={changed} />
          <section>
            <h4 className="font-semibold text-slate-500">{t('Pila de llamadas')}</h4>
            <ol className="font-mono text-slate-700">
              {halt.stack.map((f, i) => (
                <li key={`${halt.stack.length - i}:${f.name}`}>{t('{0} · línea {1}', { 0: f.name, 1: f.line })}</li>
              ))}
            </ol>
          </section>
        </>
      ) : null}
    </div>
  );
}
