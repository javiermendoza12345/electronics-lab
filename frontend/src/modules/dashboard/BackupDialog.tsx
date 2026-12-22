import { Download, FolderSync, RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { autoBackup, useBackup } from '../../app/backup';
import type { BackupName } from '../../app/backup-folder';
import { t } from '../../app/i18n';
import { saveAllEditors } from '../../app/unsaved';
import { registerParts } from '../../app/user-parts';
import { backups, myParts, readBackup, requestPersistentStorage, type Backup, type BackupItem } from '../../storage';
import { Modal } from '../editor/parts/Modal';
import { dateText } from './BackupButton';

interface Opened {
  readonly source: string;
  readonly backup: Backup;
  readonly items: readonly BackupItem[];
}
type Message = { readonly kind: 'ok' | 'error'; readonly text: string } | null;

const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Copias de seguridad: guardar en un archivo, copiar solo en una carpeta y restaurar. */
export function BackupDialog({ projects, onClose }: { readonly projects: number; readonly onClose: () => void }) {
  const [opened, setOpened] = useState<Opened | null>(null);
  const [message, setMessage] = useState<Message>(null);
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<Message>) => {
    setBusy(true);
    setMessage(null);
    try {
      setMessage(await action());
    } catch (e) {
      setMessage({ kind: 'error', text: errorText(e) });
    } finally {
      setBusy(false);
    }
  };

  const saveFile = () =>
    run(async () => {
      const complete = await saveAllEditors();
      const saved = await autoBackup.saveFile();
      if (!saved) return null;
      const text = t('Copia guardada en «{1}». Proyectos: {0}.', { 0: saved.projects, 1: saved.name });
      return complete ? { kind: 'ok', text } : { kind: 'error', text: `${text} ${t('Falta lo último de un proyecto abierto que no se pudo guardar: resuélvelo en su pestaña y repite la copia.')}` };
    });

  const open = (source: string, read: () => Promise<Blob>) =>
    run(async () => {
      const backup = await readBackup(await read());
      await saveAllEditors();
      setOpened({ source, backup, items: await backups().compare(backup) });
      return null;
    });

  const restore = (ids: ReadonlySet<string>, extras: boolean) =>
    run(async () => {
      if (!opened) return null;
      void requestPersistentStorage();
      await saveAllEditors();
      await backups().restore(opened.backup, { ids, extras });
      if (extras) registerParts(await myParts.list(), { replace: true });
      setOpened(null);
      return { kind: 'ok', text: ids.size > 0 ? t('Proyectos restaurados: {0}.', { 0: ids.size }) : t('Piezas propias y progreso restaurados.') };
    });

  return (
    <Modal title={t('Copia de seguridad')} onClose={onClose}>
      <div className="space-y-5">
        {message ? <MessageBox message={message} /> : null}
        {opened ? (
          <RestorePreview key={opened.source} opened={opened} busy={busy} onRestore={(ids, extras) => void restore(ids, extras)} onCancel={() => setOpened(null)} />
        ) : (
          <>
            <Section icon={<Download size={16} />} title={t('Guardar una copia')}>
              <p>{t('Un solo archivo con todos tus proyectos, sus versiones, tus piezas propias y tu progreso en la Academia. Guárdalo fuera de este equipo: en un USB o en la nube.')}</p>
              <button type="button" disabled={busy || projects === 0} onClick={() => void saveFile()} className="btn-primary">
                {t('Guardar copia en un archivo')}
              </button>
            </Section>
            <FolderSection projects={projects} />
            <RestoreSection busy={busy} onOpen={(source, read) => void open(source, read)} />
          </>
        )}
      </div>
    </Modal>
  );
}

function MessageBox({ message }: { readonly message: NonNullable<Message> }) {
  if (message.kind === 'ok') return <output className="block break-words rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-emerald-900">{message.text}</output>;
  return (
    <p role="alert" className="break-words rounded-lg border border-red-300 bg-red-50 p-3 text-red-900">
      {message.text}
    </p>
  );
}

function Section({ icon, title, children }: { readonly icon: ReactNode; readonly title: string; readonly children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-2 text-slate-600">
      <h3 className="flex items-center gap-2 font-semibold text-slate-800">
        {icon} {title}
      </h3>
      {children}
    </section>
  );
}

function FolderSection({ projects }: { readonly projects: number }) {
  const { supported, folder, paused, busy, error } = useBackup();
  const title = t('Copia automática en una carpeta');
  if (!supported) {
    return (
      <Section icon={<FolderSync size={16} />} title={title}>
        <p>{t('Este navegador no deja guardar en una carpeta. Funciona en Chrome y Edge para ordenador, y en la aplicación de escritorio.')}</p>
      </Section>
    );
  }
  return (
    <Section icon={<FolderSync size={16} />} title={title}>
      {folder === null ? (
        <p>{t('Elige una carpeta y, mientras la aplicación esté abierta, se guardará ahí una copia cada 10 minutos si algo cambió. Si es una carpeta de OneDrive, Google Drive o Dropbox, tendrás la copia también en la nube.')}</p>
      ) : (
        <p>
          {t('Carpeta:')} <strong className="break-all font-medium text-slate-800">{folder}</strong>.{' '}
          {paused ? t('En pausa: falta tu permiso.') : t('Se copia cada 10 minutos si algo cambió. Se conservan las 10 últimas copias y una por día de los 30 últimos días con cambios.')}
        </p>
      )}
      {error ? <MessageBox message={{ kind: 'error', text: error }} /> : null}
      <div className="flex flex-wrap gap-2">
        {folder !== null && paused ? (
          <button type="button" onClick={() => void autoBackup.resume()} className="btn-primary">
            {t('Reanudar')}
          </button>
        ) : null}
        {folder !== null && !paused ? (
          <button type="button" disabled={busy || projects === 0} onClick={() => void saveAllEditors().then(autoBackup.copyNow)} className="btn-secondary">
            {busy ? t('Copiando…') : t('Copiar ahora')}
          </button>
        ) : null}
        <button type="button" disabled={busy} onClick={() => void autoBackup.choose()} className="btn-secondary">
          {folder === null ? t('Elegir carpeta…') : t('Cambiar carpeta…')}
        </button>
        {folder !== null ? (
          <button type="button" disabled={busy} onClick={() => void autoBackup.forget()} className="btn-ghost px-2">
            {t('Dejar de copiar')}
          </button>
        ) : null}
      </div>
    </Section>
  );
}

function RestoreSection({ busy, onOpen }: { readonly busy: boolean; readonly onOpen: (source: string, read: () => Promise<Blob>) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const { folder, paused, last } = useBackup();
  const [copies, setCopies] = useState<readonly BackupName[]>([]);
  const [chosen, setChosen] = useState('');
  // Se vuelve a leer al cambiar de carpeta y después de cada copia.
  useEffect(() => {
    let cancelled = false;
    const show = (l: readonly BackupName[]) => {
      if (!cancelled) setCopies(l);
    };
    autoBackup.list().then(show, () => show([]));
    return () => {
      cancelled = true;
    };
  }, [folder, paused, last]);
  const selected = copies.find((c) => c.name === chosen) ?? copies[0];
  return (
    <Section icon={<RotateCcw size={16} />} title={t('Restaurar')}>
      <p>{t('Antes de cambiar nada verás qué contiene la copia y podrás elegir qué recuperar.')}</p>
      <input
        ref={input}
        type="file"
        accept=".gz,application/gzip"
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
        data-testid="backup-input"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) onOpen(file.name, () => Promise.resolve(file));
        }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={busy} onClick={() => input.current?.click()} className="btn-secondary">
          {t('Elegir archivo de copia…')}
        </button>
        {selected ? (
          <>
            <select aria-label={t('Copias de la carpeta')} value={selected.name} onChange={(e) => setChosen(e.target.value)} className="rounded-md border border-slate-300 bg-surface px-2 py-2 text-sm">
              {copies.map((c) => (
                <option key={c.name} value={c.name}>
                  {copyLabel(c)}
                </option>
              ))}
            </select>
            <button type="button" disabled={busy} onClick={() => onOpen(selected.name, () => autoBackup.read(selected.name))} className="btn-secondary">
              {t('Abrir copia')}
            </button>
          </>
        ) : null}
      </div>
    </Section>
  );
}

const copyLabel = ({ day, time }: BackupName): string => dateText(`${day}T${time.slice(0, 2)}:${time.slice(2, 4)}:${time.slice(4)}`);

const STATE_TEXT: Readonly<Record<BackupItem['state'], () => string>> = {
  new: () => t('No está en este equipo'),
  same: () => t('Igual que en este equipo'),
  newer: () => t('La copia es más reciente'),
  older: () => t('La copia es más antigua'),
};

function RestorePreview({ opened, busy, onRestore, onCancel }: { readonly opened: Opened; readonly busy: boolean; readonly onRestore: (ids: ReadonlySet<string>, extras: boolean) => void; readonly onCancel: () => void }) {
  const { backup, items } = opened;
  const hasExtras = backup.parts.length > 0 || backup.progress.length > 0;
  const selectable = items.filter((i) => i.state !== 'same');
  const [ids, setIds] = useState<ReadonlySet<string>>(() => new Set(items.filter((i) => i.state === 'new' || i.state === 'newer').map((i) => i.id)));
  const [extras, setExtras] = useState(hasExtras);
  const toggle = (id: string) => {
    const next = new Set(ids);
    if (!next.delete(id)) next.add(id);
    setIds(next);
  };
  const all = selectable.length > 0 && selectable.every((i) => ids.has(i.id));
  return (
    <section aria-label={t('Contenido de la copia')} className="space-y-3">
      <p className="text-slate-600">
        {t('Copia del {0}. Proyectos: {1}.', { 0: dateText(backup.createdAt), 1: items.length })} {t('No se borra nada: si reemplazas un proyecto, lo que tienes ahora queda en su historial de versiones.')}
      </p>
      {backup.damaged > 0 ? <MessageBox message={{ kind: 'error', text: t('No se pudieron leer {0} registros de la copia; el resto está bien.', { 0: backup.damaged }) }} /> : null}
      {selectable.length > 1 ? (
        <label className="flex items-center gap-2 text-slate-600">
          <input type="checkbox" checked={all} onChange={() => setIds(new Set(all ? [] : selectable.map((i) => i.id)))} />
          {t('Seleccionar todos')}
        </label>
      ) : null}
      <ul aria-label={t('Proyectos de la copia')} className="max-h-72 divide-y divide-slate-200 overflow-y-auto rounded-lg border border-slate-200">
        {items.map((i) => (
          <li key={i.id}>
            <label className="flex items-center gap-3 px-3 py-2">
              <input type="checkbox" disabled={i.state === 'same'} checked={ids.has(i.id)} onChange={() => toggle(i.id)} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-slate-900">{i.name}</span>
                <span className="block text-xs text-slate-500">
                  {i.kind === 'plc' ? t('Programa de PLC') : t('{0} componentes', { 0: i.componentCount })} {t('· modificado')} {dateText(i.updatedAt)}
                </span>
              </span>
              <span className={`shrink-0 text-xs ${i.state === 'older' ? 'text-amber-800' : 'text-slate-500'}`}>{STATE_TEXT[i.state]()}</span>
            </label>
          </li>
        ))}
      </ul>
      {hasExtras ? (
        <label className="flex items-center gap-2 text-slate-600">
          <input type="checkbox" checked={extras} onChange={(e) => setExtras(e.target.checked)} />
          {t('Añadir también las piezas propias y el progreso de la Academia')}
        </label>
      ) : null}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="btn-ghost px-3">
          {t('Volver')}
        </button>
        <button type="button" disabled={busy || (ids.size === 0 && !extras)} onClick={() => onRestore(ids, extras)} className="btn-primary">
          {t('Restaurar lo seleccionado')}
        </button>
      </div>
    </section>
  );
}
