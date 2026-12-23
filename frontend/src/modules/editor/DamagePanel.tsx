import { Flame, Wrench, Zap } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { damageEnabled, setDamageEnabled, type Damage } from '../../stores/damage';
import { key } from '../../stores/circuit/selection';
import { useEditor, useEditorStore } from './editor-context';
import { t } from '../../app/i18n';

/** Interruptor de las fallas simuladas (se recuerda en este navegador). */
export function DamageToggle() {
  const [on, setOn] = useState(damageEnabled);
  return (
    <label className="flex items-center gap-1 self-center text-xs text-slate-600" title={t('Las piezas que se sobrecargan se queman o se funden, echan humo y dejan de conducir hasta que las cambies')}>
      <input
        type="checkbox"
        checked={on}
        onChange={(e) => {
          setDamageEnabled(e.target.checked);
          setOn(e.target.checked);
        }}
      />
      <span>{t('Daños reales')}</span>
    </label>
  );
}

/** Piezas rotas en las simulaciones de esta pestaña, con el botón para cambiarlas, y protecciones disparadas, para rearmarlas. */
export function DamagePanel() {
  const damaged = useEditor((s) => s.damaged);
  const components = useEditor((s) => s.history.present.components);
  const present = [...damaged.values()].filter((d) => components.some((c) => c.id === d.componentId));
  const broken = present.filter((d) => d.kind !== 'tripped');
  const tripped = present.filter((d) => d.kind === 'tripped');
  return (
    <>
      {tripped.length > 0 ? (
        <DamageList
          label={t('Protecciones disparadas')}
          summary={tripped.length === 1 ? t('Se disparó una protección: su circuito queda abierto hasta que la rearmes.') : t('Se dispararon {0} protecciones: sus circuitos quedan abiertos hasta que las rearmes.', { 0: tripped.length })}
          items={tripped}
          action={t('Rearmar')}
          actionTitle={t('Volver a cerrarla (simula otra vez para ver el efecto)')}
          all={t('Rearmar todas')}
          tone="border-amber-300 bg-amber-50 text-amber-800"
          icon={<Zap size={16} className="shrink-0" />}
        />
      ) : null}
      {broken.length > 0 ? (
        <DamageList
          label={t('Piezas dañadas')}
          summary={(broken.length === 1 ? t('Una pieza se ha dañado') : t('{0} piezas se han dañado', { 0: broken.length })) + t(': ahora se simulan como un circuito abierto.')}
          items={broken}
          action={t('Cambiar pieza')}
          actionTitle={t('Sustituirla por una pieza nueva (vuelve a simular para ver el efecto)')}
          all={t('Cambiar todas')}
          tone="border-red-300 bg-red-50 text-red-800"
          icon={<Flame size={16} className="shrink-0" />}
        />
      ) : null}
    </>
  );
}

interface DamageListProps {
  readonly label: string;
  readonly summary: string;
  readonly items: readonly Damage[];
  readonly action: string;
  readonly actionTitle: string;
  readonly all: string;
  readonly tone: string;
  readonly icon: ReactNode;
}

function DamageList({ label, summary, items, action, actionTitle, all, tone, icon }: DamageListProps) {
  const store = useEditorStore();
  return (
    <section aria-label={label} className={`mb-3 rounded-md border px-2.5 py-1.5 text-xs ${tone}`}>
      <div className="mb-1 flex items-center gap-2">
        {icon}
        <p className="flex-1 font-semibold">{summary}</p>
        <button type="button" className="btn btn-secondary px-2 py-0.5 text-xs" onClick={() => items.forEach((d) => store.getState().repair(d.componentId))}>
          <Wrench size={13} /> {all}
        </button>
      </div>
      <ul className="space-y-1">
        {items.map((d) => (
          <li key={d.componentId} data-damage={d.componentId} className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <button type="button" className="font-semibold hover:underline" onClick={() => store.getState().select(new Set([key('c', d.componentId)]))}>
                {d.title}.
              </button>{' '}
              {d.detail}
            </div>
            <button type="button" className="shrink-0 rounded px-1.5 py-0.5 font-medium underline-offset-2 hover:underline" onClick={() => store.getState().repair(d.componentId)} title={actionTitle}>
              {action}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
