import { formatEngineering, parseEngineering, type PropertyDef, type PropertyValue } from '@elab/component-sdk';
import type { Circuit, WireEnd } from '@elab/schema';
import { FlipHorizontal2, RotateCw, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { resolveType } from '../../app/catalog';
import { WIRE_COLORS } from '../../stores/circuit/wire-style';
import { useEditor } from './editor-context';
import { t } from '../../app/i18n';

export function PropertiesPanel() {
  const circuit = useEditor((s) => s.history.present);
  const selection = useEditor((s) => s.selection);

  if (selection.size === 0) return <NothingSelected />;
  if (selection.size > 1) return <MultiSelection count={selection.size} />;
  const only = [...selection][0] ?? '';
  const id = only.slice(2);
  switch (only.slice(0, 1)) {
    case 'c':
      return <ComponentProperties key={id} id={id} />;
    case 'l':
      return <LabelProperties key={id} id={id} />;
    case 'w': {
      const wire = circuit.wires.find((w) => w.id === id);
      return wire ? (
        <Section title={t('Cable')} actions={<DeleteButton />}>
          <p className="text-sm text-slate-600">
            {t('De')} {describeEnd(circuit, wire.from)} a {describeEnd(circuit, wire.to)}.
          </p>
          <WireColorPicker current={wire.color ?? null} />
        </Section>
      ) : null;
    }
    default:
      return (
        <Section title={t('Unión')} actions={<DeleteButton />}>
          <p className="text-sm text-slate-600">{t('Punto de conexión entre cables. Borrarla elimina sus cables.')}</p>
        </Section>
      );
  }
}

/** Muestras de color para los cables seleccionados; «Auto» deja el color según la red. */
function WireColorPicker({ current }: { readonly current: string | null | undefined }) {
  const setWireColor = useEditor((s) => s.setWireColor);
  const swatch = 'h-6 w-6 rounded-full border-2 transition-transform hover:scale-110';
  return (
    <fieldset>
      <legend className="mb-1 text-xs font-medium text-slate-600">{t('Color del cable')}</legend>
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" aria-pressed={current === null} title={t('Automático (según la red)')} onClick={() => setWireColor(null)} className={`btn-ghost h-6 rounded-full px-2 text-xs ${current === null ? 'ring-2 ring-blue-500' : ''}`}>
          {t('Auto')}
        </button>
        {WIRE_COLORS.map((c) => (
          <button
            key={c.value}
            type="button"
            title={c.name}
            aria-label={t('Color {0}', { 0: c.name.toLowerCase() })}
            aria-pressed={current === c.value}
            onClick={() => setWireColor(c.value)}
            className={`${swatch} ${current === c.value ? 'border-blue-500 ring-2 ring-blue-300' : 'border-slate-300'}`}
            style={{ backgroundColor: c.value }}
          />
        ))}
      </div>
      <p className="mt-1 text-xs text-slate-500">{t('En la vista realista, Auto pinta de negro la tierra, de rojo la alimentación y de otro color cada señal.')}</p>
    </fieldset>
  );
}

function describeEnd(circuit: Circuit, end: WireEnd): string {
  if ('junctionId' in end) return t('una unión');
  const c = circuit.components.find((x) => x.id === end.componentId);
  const pin = c && resolveType(c.typeId)?.pins.find((p) => p.id === end.pinId);
  return c ? `${c.ref}.${pin?.label ?? end.pinId}` : t('un terminal');
}

function Section({ title, subtitle, actions, children }: { readonly title: string; readonly subtitle?: string; readonly actions?: ReactNode; readonly children: ReactNode }) {
  return (
    <section className="animate-fade-in space-y-3 p-3">
      <header className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
          {subtitle ? <p className="text-xs text-slate-500">{subtitle}</p> : null}
        </div>
        <div className="flex gap-1">{actions}</div>
      </header>
      {children}
    </section>
  );
}

function IconButton({ label, onClick, children }: { readonly label: string; readonly onClick: () => void; readonly children: ReactNode }) {
  return (
    <button type="button" title={label} aria-label={label} onClick={onClick} className="tool-btn p-1">
      {children}
    </button>
  );
}

function DeleteButton() {
  const del = useEditor((s) => s.deleteSelection);
  return (
    <IconButton label={t('Eliminar (Supr)')} onClick={del}>
      <Trash2 size={16} />
    </IconButton>
  );
}

/** Qué tipo de circuito es, según las categorías de sus componentes. */
function circuitKind(circuit: Circuit): string {
  // La tierra vale en cualquier tipo de circuito (en digital es el 0 lógico).
  const categories = new Set(circuit.components.filter((c) => c.typeId !== 'power.ground').map((c) => resolveType(c.typeId)?.category));
  if (circuit.components.some((c) => resolveType(c.typeId)?.models.avr !== undefined)) return t('Circuito con microcontrolador');
  const digital = [...categories].filter((c) => c === 'digital' || c === 'display').length;
  if (digital > 0 && digital === categories.size) return t('Circuito digital');
  return t('Circuito analógico');
}

function NothingSelected() {
  const project = useEditor((s) => s.project);
  const circuit = useEditor((s) => s.history.present);
  return (
    <Section title={project.name} subtitle={circuitKind(circuit)}>
      <p className="text-sm text-slate-600">
        {circuit.components.length} {t('componentes ·')} {circuit.wires.length} {t('cables ·')} {circuit.labels.length} {t('etiquetas')}
      </p>
      <dl className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1.5 rounded-md border border-slate-200 bg-slate-50 p-2 text-xs text-slate-600">
        <dt className="w-fit rounded border border-b-2 border-slate-300 bg-surface px-1 font-mono text-[10px] text-slate-700">{t('Clic en un pin')}</dt>
        <dd>{t('Empezar un cable')}</dd>
        <dt className="w-fit rounded border border-b-2 border-slate-300 bg-surface px-1 font-mono text-[10px] text-slate-700">{t('Clic / doble clic')}</dt>
        <dd>{t('Codo / terminar en el vacío')}</dd>
        <dt className="w-fit rounded border border-b-2 border-slate-300 bg-surface px-1 font-mono text-[10px] text-slate-700">{t('Doble clic')}</dt>
        <dd>{t('Ver las propiedades de la pieza')}</dd>
        <dt className="w-fit rounded border border-b-2 border-slate-300 bg-surface px-1 font-mono text-[10px] text-slate-700">{t('W · L · Esc')}</dt>
        <dd>{t('Cable · etiqueta · cancelar')}</dd>
        <dt className="w-fit rounded border border-b-2 border-slate-300 bg-surface px-1 font-mono text-[10px] text-slate-700">{t('R · F · Supr')}</dt>
        <dd>{t('Girar · reflejar · borrar')}</dd>
        <dt className="w-fit rounded border border-b-2 border-slate-300 bg-surface px-1 font-mono text-[10px] text-slate-700">{t('Ctrl+Z · Ctrl+Y')}</dt>
        <dd>{t('Deshacer · rehacer')}</dd>
        <dt className="w-fit rounded border border-b-2 border-slate-300 bg-surface px-1 font-mono text-[10px] text-slate-700">{t('Ctrl+C · Ctrl+V')}</dt>
        <dd>{t('Copiar · pegar')}</dd>
        <dt className="w-fit rounded border border-b-2 border-slate-300 bg-surface px-1 font-mono text-[10px] text-slate-700">{t('Rueda · + · −')}</dt>
        <dd>{t('Acercar o alejar')}</dd>
        <dt className="w-fit rounded border border-b-2 border-slate-300 bg-surface px-1 font-mono text-[10px] text-slate-700">{t('Botón derecho o Espacio + arrastrar')}</dt>
        <dd>{t('Mover la vista')}</dd>
        <dt className="w-fit rounded border border-b-2 border-slate-300 bg-surface px-1 font-mono text-[10px] text-slate-700">{t('Ctrl+B · Ctrl+J')}</dt>
        <dd>{t('Ocultar biblioteca o resultados')}</dd>
        <dt className="w-fit rounded border border-b-2 border-slate-300 bg-surface px-1 font-mono text-[10px] text-slate-700">{t('Ctrl+Alt+B')}</dt>
        <dd>{t('Ocultar barra derecha')}</dd>
        <dt className="w-fit rounded border border-b-2 border-slate-300 bg-surface px-1 font-mono text-[10px] text-slate-700">{t('Ctrl+Mayús+F')}</dt>
        <dd>{t('Modo foco (todo el lienzo)')}</dd>
      </dl>
    </Section>
  );
}

function MultiSelection({ count }: { readonly count: number }) {
  const hasWires = useEditor((s) => [...s.selection].some((k) => k.startsWith('w:')));
  const rotate = useEditor((s) => s.rotate);
  const flip = useEditor((s) => s.flip);
  return (
    <Section
      title={t('{0} elementos seleccionados', { 0: count })}
      actions={
        <>
          <IconButton label={t('Girar (R)')} onClick={rotate}>
            <RotateCw size={16} />
          </IconButton>
          <IconButton label={t('Reflejar (F)')} onClick={flip}>
            <FlipHorizontal2 size={16} />
          </IconButton>
          <DeleteButton />
        </>
      }
    >
      <p className="text-sm text-slate-600">{t('Arrastra cualquiera de ellos para mover el grupo. En Organizar (barra superior) puedes alinearlos, repartirlos y agruparlos.')}</p>
      {hasWires ? <WireColorPicker current={undefined} /> : null}
    </Section>
  );
}

function ComponentProperties({ id }: { readonly id: string }) {
  const inst = useEditor((s) => s.history.present.components.find((c) => c.id === id));
  const setRef = useEditor((s) => s.setRef);
  const setProperty = useEditor((s) => s.setProperty);
  const rotate = useEditor((s) => s.rotate);
  const flip = useEditor((s) => s.flip);
  if (!inst) return null;
  const def = resolveType(inst.typeId);
  if (!def) {
    return (
      <Section title={inst.ref} subtitle={inst.typeId} actions={<DeleteButton />}>
        <p className="text-sm text-red-800">{t('Este tipo de componente no existe en esta versión. Se conserva tal cual, pero no se puede editar. Si el proyecto viene de una versión más nueva, actualiza la aplicación.')}</p>
      </Section>
    );
  }
  return (
    <Section
      title={def.name}
      subtitle={`${inst.ref} · ${def.typeId}`}
      actions={
        <>
          <IconButton label={t('Girar (R)')} onClick={rotate}>
            <RotateCw size={16} />
          </IconButton>
          <IconButton label={t('Reflejar (F)')} onClick={flip}>
            <FlipHorizontal2 size={16} />
          </IconButton>
          <DeleteButton />
        </>
      }
    >
      <TextField label={t('Referencia')} value={inst.ref} onCommit={(v) => setRef(inst.id, v)} />
      {def.properties.map((prop) => (
        <PropertyField key={prop.key} prop={prop} value={inst.props[prop.key] ?? prop.default} onCommit={(v) => setProperty(inst.id, prop.key, v)} />
      ))}
      <p className="text-xs text-slate-500">{def.docs.description}</p>
      <p className="text-xs text-slate-400">
        {t('Giro')} {inst.rotation}°{inst.flipped ? t(' · reflejado') : ''} {t('· posición (')}{inst.position.x}, {inst.position.y})
      </p>
    </Section>
  );
}

function LabelProperties({ id }: { readonly id: string }) {
  const label = useEditor((s) => s.history.present.labels.find((l) => l.id === id));
  const rename = useEditor((s) => s.renameLabel);
  if (!label) return null;
  return (
    <Section title={t('Etiqueta de red')} subtitle={t('Une todos los puntos con el mismo nombre')} actions={<DeleteButton />}>
      <TextField label={t('Nombre de red')} value={label.name} onCommit={(v) => rename(label.id, v)} />
      <p className="text-xs text-slate-500">{t('Los nombres GND y 0 equivalen a la tierra del circuito.')}</p>
    </Section>
  );
}

type Commit<T> = (value: T) => string | null;

function PropertyField({ prop, value, onCommit }: { readonly prop: PropertyDef; readonly value: PropertyValue; readonly onCommit: Commit<PropertyValue> }) {
  switch (prop.type) {
    case 'number':
      if (prop.unit === '%' && prop.min === 0 && prop.max === 100 && typeof value === 'number') return <PercentField prop={prop} value={value} onCommit={onCommit} />;
      return (
        <TextField
          label={prop.label}
          value={typeof value === 'number' ? formatEngineering(value, prop.unit ?? '') : String(value)}
          hint={prop.unit ? t('En {0}; admite prefijos: 4k7, 10u, 1meg', { 0: prop.unit }) : undefined}
          onCommit={(text) => {
            const n = parseEngineering(text, prop.unit);
            return n === null ? t('{0}: "{1}" no es un número válido.', { 0: prop.label, 1: text }) : onCommit(n);
          }}
        />
      );
    case 'enum':
      return (
        <Field label={prop.label}>
          {(fieldId) => (
            <select id={fieldId} value={String(value)} onChange={(e) => onCommit(e.target.value)} className="w-full rounded-md border border-slate-300 bg-surface px-2 py-1 text-sm">
              {prop.options.map((o) => (
                <option key={o} value={o}>
                  {t(o)}
                </option>
              ))}
            </select>
          )}
        </Field>
      );
    case 'boolean':
      return (
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={value === true} onChange={(e) => onCommit(e.target.checked)} />
          {prop.label}
        </label>
      );
    case 'string':
      return <TextField label={prop.label} value={String(value)} onCommit={(v) => onCommit(v)} />;
  }
}

/**
 * Porcentaje (cursor de un potenciómetro, sintonía): deslizador más el valor exacto.
 * El deslizador solo confirma al soltarlo, para no llenar el historial de pasos.
 */
function PercentField({ prop, value, onCommit }: { readonly prop: PropertyDef; readonly value: number; readonly onCommit: Commit<PropertyValue> }) {
  const [drag, setDrag] = useState<number | null>(null);
  const shown = drag ?? value;
  const commit = () => {
    if (drag !== null && drag !== value) onCommit(drag);
    setDrag(null);
  };
  return (
    <div className="space-y-1">
      <TextField
        label={prop.label}
        value={formatEngineering(value, '%')}
        onCommit={(text) => {
          const n = parseEngineering(text, '%');
          return n === null || n < 0 || n > 100 ? t('{0}: "{1}" debe estar entre 0 y 100 %.', { 0: prop.label, 1: text }) : onCommit(n);
        }}
      />
      <input
        type="range"
        min={0}
        max={100}
        step={0.5}
        value={shown}
        aria-label={t('{0} (deslizador)', { 0: prop.label })}
        onChange={(e) => setDrag(Number(e.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
        className="w-full accent-blue-600"
      />
    </div>
  );
}

let fieldCounter = 0;

function Field({ label, error, hint, children }: { readonly label: string; readonly error?: string | null; readonly hint?: string | undefined; readonly children: (id: string) => ReactNode }) {
  const [fieldId] = useState(() => `field-${++fieldCounter}`);
  return (
    <div className="space-y-1">
      <label htmlFor={fieldId} className="block text-xs font-medium text-slate-600">
        {label}
      </label>
      {children(fieldId)}
      {error ? (
        <p role="alert" className="text-xs text-red-800">
          {error}
        </p>
      ) : hint ? (
        <p className="text-[11px] text-slate-400">{hint}</p>
      ) : null}
    </div>
  );
}

/** Campo de texto que confirma con Intro o al salir; Esc descarta. Muestra el error de validación. */
function TextField({ label, value, hint, onCommit }: { readonly label: string; readonly value: string; readonly hint?: string | undefined; readonly onCommit: Commit<string> }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const commit = () => {
    if (draft === null || draft === value) {
      setDraft(null);
      return;
    }
    const err = onCommit(draft);
    setError(err);
    if (!err) setDraft(null);
  };
  return (
    <Field label={label} error={error} hint={hint}>
      {(fieldId) => (
        <input
          id={fieldId}
          value={draft ?? value}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit();
            if (e.key === 'Escape') {
              setDraft(null);
              setError(null);
            }
          }}
          aria-invalid={error ? true : undefined}
          className={`w-full rounded border px-2 py-1 font-mono text-sm ${error ? 'border-red-500' : 'border-slate-300'}`}
        />
      )}
    </Field>
  );
}
