import { Flame, Wrench } from 'lucide-react';
import { useState } from 'react';
import { damageEnabled, setDamageEnabled } from '../../stores/damage';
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

/** Piezas rotas en las simulaciones de esta pestaña, con el botón para cambiarlas por nuevas. */
export function DamagePanel() {
  const store = useEditorStore();
  const damaged = useEditor((s) => s.damaged);
  const components = useEditor((s) => s.history.present.components);
  const present = [...damaged.values()].filter((d) => components.some((c) => c.id === d.componentId));
  if (present.length === 0) return null;
  return (
    <section aria-label={t('Piezas dañadas')} className="mb-3 rounded-md border border-red-300 bg-red-50 px-2.5 py-1.5 text-xs text-red-800">
      <div className="mb-1 flex items-center gap-2">
        <Flame size={16} className="shrink-0" />
        <p className="flex-1 font-semibold">
          {present.length === 1 ? t('Una pieza se ha dañado') : t('{0} piezas se han dañado', { 0: present.length })}{t(': ahora se simulan como un circuito abierto.')}
        </p>
        <button type="button" className="btn btn-secondary px-2 py-0.5 text-xs" onClick={() => store.getState().repair()}>
          <Wrench size={13} /> {t('Cambiar todas')}
        </button>
      </div>
      <ul className="space-y-1">
        {present.map((d) => (
          <li key={d.componentId} data-damage={d.componentId} className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <button type="button" className="font-semibold hover:underline" onClick={() => store.getState().select(new Set([key('c', d.componentId)]))}>
                {d.title}.
              </button>{' '}
              {d.detail}
            </div>
            <button type="button" className="shrink-0 rounded px-1.5 py-0.5 font-medium underline-offset-2 hover:underline" onClick={() => store.getState().repair(d.componentId)} title={t('Sustituirla por una pieza nueva (vuelve a simular para ver el efecto)')}>
              {t('Cambiar pieza')}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
