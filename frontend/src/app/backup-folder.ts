import { invoke, isTauri } from '@tauri-apps/api/core';
import { backups } from '../storage';
import { t } from './i18n';

/**
 * Carpeta donde se guardan las copias automáticas:
 * - En el escritorio (Tauri), los comandos `backup_*` del lado Rust, que recuerda la carpeta
 *   y solo toca en ella los archivos con nombre de copia.
 * - En Chrome y Edge, la File System Access API; el navegador puede volver a pedir permiso
 *   al abrir la aplicación.
 * Firefox y Safari no dejan escribir en una carpeta: allí solo hay copias en archivo.
 */
export interface BackupFolder {
  /** Nombre (navegador) o ruta (escritorio) para mostrar. */
  readonly label: string;
  /** Con `ask` pide permiso si hace falta: solo desde un clic. */
  ready(ask: boolean): Promise<boolean>;
  list(): Promise<string[]>;
  write(name: string, blob: Blob): Promise<void>;
  read(name: string): Promise<Blob>;
  remove(name: string): Promise<void>;
}

export interface FolderAccess {
  readonly supported: boolean;
  /** La carpeta elegida en otra sesión, si la hay. */
  saved(): Promise<BackupFolder | null>;
  /** Abre el selector; null si la persona lo cancela. */
  choose(): Promise<BackupFolder | null>;
  forget(): Promise<void>;
}

/** `electronics-lab-2026-12-22-093000-a1b2c3.elab.gz`: fecha local y equipo. */
const NAME = /^electronics-lab-(\d{4}-\d\d-\d\d)-(\d{6})-([a-z0-9]{6})\.elab\.gz$/;

export interface BackupName {
  readonly name: string;
  readonly day: string;
  readonly time: string;
  readonly device: string;
}

export function parseBackupName(name: string): BackupName | null {
  const [, day, time, device] = NAME.exec(name) ?? [];
  return day && time && device ? { name, day, time, device } : null;
}

const two = (n: number): string => String(n).padStart(2, '0');

export function backupName(now: Date, device: string): string {
  const day = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  return `electronics-lab-${day}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}-${device}.elab.gz`;
}

/** De la más reciente a la más antigua; ignora los demás archivos de la carpeta. */
export const sortedBackups = (names: readonly string[]): BackupName[] =>
  names
    .map(parseBackupName)
    .filter((n) => n !== null)
    .sort((a, b) => `${b.day}${b.time}`.localeCompare(`${a.day}${a.time}`));

export const KEEP_RECENT = 10;
export const KEEP_DAYS = 30;

/**
 * Copias de este equipo que ya sobran: quedan las últimas 10 y la última de cada uno de los
 * 30 días más recientes en que hubo copia. Las de otros equipos no se tocan.
 */
export function expiredBackups(names: readonly string[], device: string): string[] {
  const own = sortedBackups(names).filter((n) => n.device === device);
  const days = new Set<string>();
  return own
    .filter((n, i) => {
      const lastOfDay = !days.has(n.day) && days.size < KEEP_DAYS;
      days.add(n.day);
      return i >= KEEP_RECENT && !lastOfDay;
    })
    .map((n) => n.name);
}

// ───────────────────────── Escritorio ─────────────────────────

const desktopFolder = (path: string): BackupFolder => ({
  label: path,
  ready: () => Promise.resolve(true),
  list: () => invoke('backup_list'),
  write: async (name, blob) => invoke('backup_write', new Uint8Array(await blob.arrayBuffer()), { headers: { name } }),
  read: async (name) => new Blob([await invoke<ArrayBuffer>('backup_read', { name })]),
  remove: (name) => invoke('backup_remove', { name }),
});

const desktopAccess: FolderAccess = {
  supported: true,
  async saved() {
    const path = await invoke<string | null>('backup_folder');
    return path === null ? null : desktopFolder(path);
  },
  async choose() {
    const path = await invoke<string | null>('backup_choose', { title: t('Carpeta para las copias de seguridad') });
    return path === null ? null : desktopFolder(path);
  },
  forget: () => invoke('backup_forget'),
};

/** En el escritorio, «Guardar como…» del sistema. false si la persona lo cancela. */
export async function saveBackupAs(name: string, blob: Blob): Promise<boolean> {
  return invoke('backup_save_as', new Uint8Array(await blob.arrayBuffer()), { headers: { name } });
}

// ───────────────────────── Navegador ─────────────────────────

/** Lo que aún no está en lib.dom de TypeScript. */
interface PermissionedHandle extends FileSystemDirectoryHandle {
  queryPermission(options: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission(options: { mode: 'readwrite' }): Promise<PermissionState>;
}
type DirectoryPicker = (options: { id: string; mode: 'readwrite'; startIn: 'documents' }) => Promise<FileSystemDirectoryHandle>;
const picker = (): DirectoryPicker | undefined => (globalThis as { showDirectoryPicker?: DirectoryPicker }).showDirectoryPicker;

export function webFolder(handle: FileSystemDirectoryHandle): BackupFolder {
  const h = handle as PermissionedHandle;
  const mode = { mode: 'readwrite' } as const;
  return {
    label: handle.name,
    async ready(ask) {
      if ((await h.queryPermission(mode)) === 'granted') return true;
      return ask && (await h.requestPermission(mode)) === 'granted';
    },
    async list() {
      const names: string[] = [];
      for await (const name of handle.keys()) names.push(name);
      return names;
    },
    async write(name, blob) {
      const file = await handle.getFileHandle(name, { create: true });
      // El navegador escribe aparte y sustituye al cerrar: nunca queda una copia a medias.
      const out = await file.createWritable();
      try {
        await out.write(blob);
        await out.close();
      } catch (e) {
        await handle.removeEntry(name).catch(() => undefined);
        throw e;
      }
    },
    read: async (name) => (await handle.getFileHandle(name)).getFile(),
    remove: (name) => handle.removeEntry(name),
  };
}

const webAccess: FolderAccess = {
  get supported() {
    return picker() !== undefined;
  },
  async saved() {
    const { folder } = await backups().settings();
    return folder ? webFolder(folder) : null;
  },
  async choose() {
    try {
      const handle = await picker()?.({ id: 'copias', mode: 'readwrite', startIn: 'documents' });
      if (!handle) return null;
      await backups().updateSettings({ folder: handle });
      return webFolder(handle);
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return null;
      throw e;
    }
  },
  forget: () => backups().updateSettings({ folder: undefined }),
};

export const folderAccess = (): FolderAccess => (isTauri() ? desktopAccess : webAccess);
