import { parseSpiceLibrary } from '@elab/analog';
import { partDefinition } from '@elab/catalog';
import { LibraryPart as LibraryPartSchema, type LibraryParam, type LibraryPart } from '@elab/schema';
import { CheckCircle2, LayoutTemplate, Loader2, XCircle } from 'lucide-react';
import { useMemo, useState } from 'react';
import { blockPorts, portPinId } from '../../../app/blocks';
import { boxSymbol, newTypeId, registerParts, unregisterPart } from '../../../app/user-parts';
import { myParts } from '../../../storage';
import { checkPart, type PartCheck } from './check-part';
import { Modal } from './Modal';
import { SymbolEditor, symbolSize, type SymbolValue } from './SymbolEditor';
import { t } from '../../../app/i18n';

const EXAMPLE = `* Ejemplo: filtro RC de paso bajo con la resistencia como parámetro
.subckt FILTRO_RC entrada salida masa params: R=10k
R1 entrada salida {R}
C1 salida masa 100n
.ends`;

/** Pieza nueva vacía, con el ejemplo de un filtro RC para empezar. */
export function blankPart(): LibraryPart {
  const box = boxSymbol('FILTRO_RC', ['entrada', 'masa', 'salida']);
  return {
    typeId: newTypeId('pieza'),
    version: 1,
    name: t('Mi pieza'),
    refPrefix: 'U',
    description: '',
    params: [{ key: 'R', label: 'R', default: 10_000, unit: 'Ω' }],
    ...box,
    model: { kind: 'spice', subckt: 'FILTRO_RC', text: EXAMPLE.split('\n').slice(1).join('\n'), ports: ['entrada', 'salida', 'masa'] },
  };
}

const field = 'w-full rounded-md border border-slate-300 bg-surface px-2 py-1 text-sm text-slate-800';

/**
 * Crear o editar una pieza propia: datos, modelo SPICE (un `.subckt` y qué pin va a cada
 * puerto), parámetros y el símbolo dibujado a mano. Se prueba en ngspice al guardar.
 */
export function PartEditor({ initial, saved, onClose, onSaved }: { readonly initial: LibraryPart; readonly saved: boolean; readonly onClose: () => void; readonly onSaved: (part: LibraryPart) => void }) {
  const [part, setPart] = useState<LibraryPart>(initial);
  const [text, setText] = useState(initial.model.kind === 'spice' ? initial.model.text : '');
  const [check, setCheck] = useState<PartCheck | 'pending' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const spice = part.model.kind === 'spice' ? part.model : null;

  const library = useMemo(() => parseSpiceLibrary(text), [text]);
  const choices = library.models;
  const current = choices.find((m) => m.subckt === spice?.subckt) ?? choices[0];

  const update = (patch: Partial<LibraryPart>) => {
    setPart((p) => ({ ...p, ...patch }));
    setCheck(null);
  };
  const setModel = (subckt: string, keepPorts = false) => {
    const m = choices.find((c) => c.subckt === subckt);
    if (!m || !spice) return;
    const pins = part.pins.map((p) => p.id);
    const ports = keepPorts && spice.ports.length === m.ports.length ? spice.ports : m.ports.map((name, i) => (pins.includes(name) ? name : (pins[i] ?? pins[0] ?? '')));
    const params: LibraryParam[] = m.params.map((p) => part.params.find((q) => q.key === p.key) ?? { key: p.key, label: p.key, default: p.default });
    update({ model: { kind: 'spice', subckt: m.subckt, text: m.text, ports }, params });
  };

  const symbol: SymbolValue = { pins: part.pins, shapes: part.symbol.shapes };
  const setSymbol = (v: SymbolValue) => update({ pins: [...v.pins], symbol: { ...symbolSize(v), shapes: [...v.shapes] } });
  const autoBox = () => {
    if (!current) return;
    const box = boxSymbol(part.name, current.ports);
    update({ pins: box.pins, symbol: box.symbol, model: { kind: 'spice', subckt: current.subckt, text: current.text, ports: box.pins.map((p) => p.id) } });
  };

  /** Problemas que impiden guardar, en palabras. */
  const problems = useMemo(() => {
    const out: string[] = [];
    if (part.model.kind === 'block') {
      const pinIds = new Set(part.pins.map((p) => p.id));
      const missing = blockPorts(part.model.circuit).map(portPinId).filter((id) => !pinIds.has(id));
      if (missing.length > 0) out.push(t('Faltan los pines de los puertos {0}.', { 0: missing.join(', ') }));
      return out;
    }
    if (!spice) return out;
    if (!current) out.push(t('El modelo SPICE no contiene ningún .subckt ni .model utilizable.'));
    if (current && spice.ports.length !== current.ports.length) out.push(t('El subcircuito tiene {0} puertos: elige un pin para cada uno.', { 0: current.ports.length }));
    const pinIds = new Set(part.pins.map((p) => p.id));
    if (spice.ports.some((p) => !pinIds.has(p))) out.push(t('Hay puertos sin pin del símbolo.'));
    if (new Set(spice.ports).size !== spice.ports.length) out.push(t('Dos puertos van al mismo pin.'));
    const parsed = LibraryPartSchema.safeParse(part);
    if (!parsed.success) out.push(...parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`));
    else {
      try {
        partDefinition(parsed.data);
      } catch (e) {
        out.push(e instanceof Error ? e.message : String(e));
      }
    }
    return out;
  }, [part, spice, current]);

  const save = async () => {
    setError(null);
    const next: LibraryPart = { ...part, version: saved ? initial.version + 1 : part.version };
    setCheck('pending');
    const result = await checkPart(next);
    setCheck(result);
    if (!result.ok) return;
    try {
      await myParts.save(next);
      registerParts([next], { replace: true });
      onSaved(next);
      onClose();
    } catch (e) {
      setError(t('No se pudo guardar: {0}', { 0: e instanceof Error ? e.message : String(e) }));
    }
  };
  const remove = async () => {
    await myParts.remove(part.typeId);
    unregisterPart(part.typeId);
    onClose();
  };

  return (
    <Modal
      title={saved ? t('Editar pieza: {0}', { 0: initial.name }) : t('Nueva pieza')}
      onClose={onClose}
      wide
      footer={
        <>
          {saved ? (
            <button type="button" className="btn-ghost mr-auto !text-red-700" onClick={() => void remove()} title={t('Los proyectos que ya la usan la conservan')}>
              {t('Quitar de mi biblioteca')}
            </button>
          ) : null}
          <CheckBadge check={check} />
          <button type="button" className="btn-secondary" onClick={onClose}>
            {t('Cancelar')}
          </button>
          <button type="button" className="btn-primary" disabled={problems.length > 0 || check === 'pending'} onClick={() => void save()}>
            {t('Probar y guardar')}
          </button>
        </>
      }
    >
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <section className="space-y-3">
          <div className="grid grid-cols-[1fr_6rem] gap-2">
            <label className="block">
              <span className="mb-0.5 block text-xs font-medium text-slate-600">{t('Nombre')}</span>
              <input aria-label={t('Nombre de la pieza')} className={field} value={part.name} maxLength={64} onChange={(e) => update({ name: e.target.value })} />
            </label>
            <label className="block">
              <span className="mb-0.5 block text-xs font-medium text-slate-600">{t('Prefijo')}</span>
              <input
                aria-label={t('Prefijo de referencia')}
                className={field}
                value={part.refPrefix}
                maxLength={4}
                onChange={(e) => update({ refPrefix: e.target.value.toUpperCase().replace(/[^A-Z]/g, '') })}
              />
            </label>
          </div>
          <label className="block">
            <span className="mb-0.5 block text-xs font-medium text-slate-600">{t('Descripción')}</span>
            <input aria-label={t('Descripción de la pieza')} className={field} value={part.description} maxLength={2000} onChange={(e) => update({ description: e.target.value })} />
          </label>
          {spice ? (
            <>
              <label className="block">
                <span className="mb-0.5 block text-xs font-medium text-slate-600">{t('Modelo SPICE (.subckt o .model)')}</span>
                <textarea
                  aria-label={t('Modelo SPICE')}
                  className={`${field} font-mono text-xs`}
                  rows={9}
                  spellCheck={false}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onBlur={() => current && setModel(current.subckt, true)}
                />
              </label>
              {library.warnings.length > 0 || (current?.warnings.length ?? 0) > 0 ? (
                <ul className="text-xs text-amber-800">
                  {[...library.warnings, ...(current?.warnings ?? [])].map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              ) : null}
              {choices.length > 1 ? (
                <label className="block">
                  <span className="mb-0.5 block text-xs font-medium text-slate-600">{t('Subcircuito que usa la pieza')}</span>
                  <select aria-label={t('Subcircuito')} className={field} value={current?.subckt ?? ''} onChange={(e) => setModel(e.target.value)}>
                    {choices.map((c) => (
                      <option key={c.subckt} value={c.subckt}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              {current ? (
                <fieldset className="rounded-md border border-slate-200 p-2">
                  <legend className="px-1 text-xs font-medium text-slate-600">{t('Puertos del subcircuito → pines del símbolo')}</legend>
                  <div className="grid grid-cols-2 gap-1.5">
                    {current.ports.map((port, i) => (
                      <label key={`${port}-${i}`} className="flex items-center gap-1.5 text-xs">
                        <span className="w-16 truncate font-mono text-slate-700">{port}</span>
                        <select
                          aria-label={t('Pin para el puerto {0}', { 0: port })}
                          className="min-w-0 flex-1 rounded border border-slate-300 bg-surface px-1 py-0.5"
                          value={spice.ports[i] ?? ''}
                          onChange={(e) => {
                            const ports = current.ports.map((_, k) => (k === i ? e.target.value : (spice.ports[k] ?? '')));
                            update({ model: { ...spice, subckt: current.subckt, text: current.text, ports } });
                          }}
                        >
                          <option value="">—</option>
                          {part.pins.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.id}
                              {p.label && p.label !== p.id ? ` (${p.label})` : ''}
                            </option>
                          ))}
                        </select>
                      </label>
                    ))}
                  </div>
                </fieldset>
              ) : null}
              {part.params.length > 0 ? (
                <fieldset className="rounded-md border border-slate-200 p-2">
                  <legend className="px-1 text-xs font-medium text-slate-600">{t('Parámetros (se cambian en Propiedades)')}</legend>
                  {part.params.map((p, i) => (
                    <div key={p.key} className="mb-1 grid grid-cols-[4rem_1fr_5rem] items-center gap-1.5 text-xs">
                      <span className="font-mono text-slate-700">{p.key}</span>
                      <input
                        aria-label={t('Nombre visible de {0}', { 0: p.key })}
                        className="rounded border border-slate-300 bg-surface px-1.5 py-0.5"
                        value={p.label}
                        maxLength={64}
                        onChange={(e) => update({ params: part.params.map((q, k) => (k === i ? { ...q, label: e.target.value || q.key } : q)) })}
                      />
                      <input
                        aria-label={t('Unidad de {0}', { 0: p.key })}
                        placeholder="unidad"
                        className="rounded border border-slate-300 bg-surface px-1.5 py-0.5"
                        value={p.unit ?? ''}
                        maxLength={8}
                        onChange={(e) => update({ params: part.params.map((x, k) => (k === i ? withUnit(x, e.target.value) : x)) })}
                      />
                    </div>
                  ))}
                </fieldset>
              ) : null}
            </>
          ) : null}
        </section>
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-medium text-slate-600">{t('Símbolo')}</h3>
            <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={autoBox} disabled={!current} title={t('Sustituye el dibujo por una caja con un pin por puerto')}>
              <LayoutTemplate size={14} /> {t('Caja automática')}
            </button>
          </div>
          <SymbolEditor value={symbol} onChange={setSymbol} />
          {problems.length > 0 ? (
            <ul className="space-y-0.5 text-xs text-red-800" aria-label={t('Falta para guardar')}>
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          ) : null}
          {check && check !== 'pending' && !check.ok ? (
            <div className="rounded-md bg-red-50 p-2 text-xs text-red-800">
              <p className="font-medium">{t('ngspice no acepta el modelo:')} {check.message}</p>
              {check.detail ? <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap font-mono text-[10px]">{check.detail}</pre> : null}
            </div>
          ) : null}
          {error ? <p className="text-xs text-red-800">{error}</p> : null}
        </section>
      </div>
    </Modal>
  );
}

/** El parámetro con otra unidad (sin unidad si queda vacía). */
const withUnit = (p: LibraryParam, unit: string): LibraryParam => (unit ? { key: p.key, label: p.label, default: p.default, unit } : { key: p.key, label: p.label, default: p.default });

function CheckBadge({ check }: { readonly check: PartCheck | 'pending' | null }) {
  if (check === 'pending')
    return (
      <span className="flex items-center gap-1 text-xs text-slate-500">
        <Loader2 size={13} className="animate-spin" /> {t('Probando en ngspice…')}
      </span>
    );
  if (check?.ok)
    return (
      <span className="flex items-center gap-1 text-xs text-emerald-800">
        <CheckCircle2 size={13} /> {t('Funciona en ngspice')}
      </span>
    );
  if (check)
    return (
      <span className="flex items-center gap-1 text-xs text-red-800">
        <XCircle size={13} /> {t('No funciona')}
      </span>
    );
  return null;
}
