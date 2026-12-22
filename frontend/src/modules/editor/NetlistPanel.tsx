import { formatEngineering } from '@elab/component-sdk';
import type { Diagnostic, Netlist } from '@elab/netlist';
import type { Circuit } from '@elab/schema';
import { AlertTriangle, ChevronDown, CircleAlert, Info, Network } from 'lucide-react';
import type { ReactNode } from 'react';
import { resolveType } from '../../app/catalog';
import { byId } from '../../stores/circuit/geometry';
import { key, type ItemKey } from '../../stores/circuit/selection';
import { useEditor } from './editor-context';
import { t } from '../../app/i18n';

/** Redes eléctricas derivadas del esquema y diagnósticos del circuito. */
export function NetlistPanel({
  netlist,
  voltages,
  collapsed = false,
  onToggle,
}: {
  readonly netlist: Netlist;
  readonly voltages?: ReadonlyMap<string, number> | undefined;
  readonly collapsed?: boolean;
  readonly onToggle?: () => void;
}) {
  const circuit = useEditor((s) => s.history.present);
  const highlightNet = useEditor((s) => s.highlightNet);
  const setHighlightNet = useEditor((s) => s.setHighlightNet);
  const select = useEditor((s) => s.select);

  const refOf = new Map(circuit.components.map((c) => [c.id, c.ref]));
  const pinLabel = (componentId: string, pinId: string): string => {
    const c = byId(circuit.components, componentId);
    const label = c && resolveType(c.typeId)?.pins.find((p) => p.id === pinId)?.label;
    return `${refOf.get(componentId) ?? '?'}.${label ?? pinId}`;
  };

  // Los agujeros de una protoboard se resumen: una tira sin nada insertado no se lista.
  const socket = new Set(circuit.components.filter((c) => resolveType(c.typeId)?.socket === true).map((c) => c.id));
  const nets = netlist.nets.flatMap((net) => {
    // Lo que hay dentro de un bloque no está en este circuito y no tiene nombre que enseñar.
    const pins = net.pins.filter((p) => !socket.has(p.componentId) && refOf.has(p.componentId));
    if (pins.length === 0 && net.labels.length === 0 && !net.isGround) return [];
    const holes = new Map<string, number>();
    for (const p of net.pins) if (socket.has(p.componentId)) holes.set(p.componentId, (holes.get(p.componentId) ?? 0) + 1);
    const labels = [...pins.map((p) => pinLabel(p.componentId, p.pinId)), ...[...holes].map(([id, n]) => `${refOf.get(id) ?? '?'} (${n} agujeros)`)];
    return [{ net, labels }];
  });

  return (
    <section className={`flex min-h-0 flex-col border-t border-slate-200 ${collapsed ? 'shrink-0' : 'flex-1'}`} aria-label={t('Netlist')}>
      <h2 className="border-b border-slate-200 bg-slate-50">
        <SectionToggle label={t('Netlist')} icon={<Network size={13} />} collapsed={collapsed} controls="netlist-body" {...(onToggle ? { onToggle } : {})}>
          {nets.length} {t('redes')}
        </SectionToggle>
      </h2>
      <div id="netlist-body" hidden={collapsed} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {netlist.diagnostics.length > 0 ? (
          <ul className="space-y-1" aria-label={t('Diagnósticos del circuito')}>
            {netlist.diagnostics.map((d, i) => (
              <li key={i}>
                <button
                  type="button"
                  onClick={() => select(diagnosticSelection(circuit, d))}
                  className="flex w-full items-start gap-2 rounded px-1 py-1 text-left text-xs hover:bg-slate-100"
                >
                  <SeverityIcon severity={d.severity} />
                  <span>
                    <span className="text-slate-800">{d.message}</span>
                    {d.hint ? <span className="block text-slate-500">{d.hint}</span> : null}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : circuit.components.length > 0 ? (
          <p className="rounded bg-emerald-50 px-2 py-1 text-xs text-emerald-800">{t('Sin problemas de conexión.')}</p>
        ) : (
          <p className="text-xs text-slate-500">{t('Coloca componentes y únelos con cables para ver sus redes.')}</p>
        )}
        <ul className="space-y-1 font-mono text-xs">
          {nets.map(({ net, labels }) => (
            <li
              key={net.id}
              onMouseEnter={() => setHighlightNet(net.id)}
              onMouseLeave={() => setHighlightNet(null)}
              className={`cursor-default rounded px-1 py-0.5 hover:bg-slate-100 ${highlightNet === net.id ? 'bg-amber-100 hover:bg-amber-100' : ''}`}
              data-net={net.id}
            >
              <span className={`font-semibold ${net.isGround ? 'text-slate-900' : 'text-emerald-800'}`}>{net.isGround ? '0 (GND)' : net.id}</span>
              {voltages?.has(net.id) && !net.isGround ? (
                <span className="ml-1 rounded bg-amber-100 px-1 text-amber-900" data-net-voltage={net.id}>
                  {formatEngineering(voltages.get(net.id) ?? Number.NaN, 'V', 4)}
                </span>
              ) : null}
              <span className="text-slate-600">: {labels.join(', ')}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function SeverityIcon({ severity }: { readonly severity: Diagnostic['severity'] }) {
  if (severity === 'error') return <CircleAlert size={14} className="mt-0.5 shrink-0 text-red-800" aria-label={t('Error')} />;
  if (severity === 'warning') return <AlertTriangle size={14} className="mt-0.5 shrink-0 text-amber-800" aria-label={t('Aviso')} />;
  return <Info size={14} className="mt-0.5 shrink-0 text-sky-600" aria-label={t('Información')} />;
}

function diagnosticSelection(circuit: Circuit, d: Diagnostic): Set<ItemKey> {
  const out = new Set<ItemKey>();
  for (const t of d.targets) {
    if (t.componentId && circuit.components.some((c) => c.id === t.componentId)) out.add(key('c', t.componentId));
    if (t.wireId) out.add(key('w', t.wireId));
  }
  return out;
}

/**
 * Cabecera de una sección de la barra derecha. Con onToggle, toda la cabecera es un
 * botón que contrae o despliega la sección (como los acordeones de KiCad).
 */
export function SectionToggle({
  label,
  icon,
  collapsed,
  controls,
  onToggle,
  children,
}: {
  readonly label: string;
  readonly icon: ReactNode;
  readonly collapsed: boolean;
  readonly controls: string;
  readonly onToggle?: () => void;
  readonly children?: ReactNode;
}) {
  const content = (
    <>
      <span className="flex items-center gap-1.5">
        {icon} {label}
      </span>
      <span className="flex items-center gap-1 font-normal tracking-normal normal-case">
        {children}
        {onToggle ? <ChevronDown size={13} aria-hidden="true" className={`transition-transform ${collapsed ? '-rotate-90' : ''}`} /> : null}
      </span>
    </>
  );
  if (!onToggle) return <span className="panel-title justify-between px-3 py-2">{content}</span>;
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={!collapsed}
      aria-controls={controls}
      title={collapsed ? t('Desplegar {0}', { 0: label.toLowerCase() }) : t('Contraer {0}', { 0: label.toLowerCase() })}
      className="panel-title w-full justify-between px-3 py-2 hover:bg-slate-100 hover:text-slate-700"
    >
      {content}
    </button>
  );
}
