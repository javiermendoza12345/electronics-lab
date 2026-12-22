import { useSyncExternalStore } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { backups, downloadBlob, type BackupRepository } from '../storage';
import { backupName, expiredBackups, folderAccess, saveBackupAs, sortedBackups, type BackupFolder, type BackupName, type FolderAccess } from './backup-folder';
import { t } from './i18n';

/**
 * Copias automáticas en la carpeta elegida: mientras la aplicación está abierta, cada pocos
 * minutos si algo cambió. Nunca se copia un almacén vacío, para que perder los datos del
 * navegador no llegue a la carpeta.
 */
export interface BackupState {
  /** Este navegador (o el escritorio) sabe guardar en una carpeta. */
  readonly supported: boolean;
  /** Ya se leyeron los ajustes guardados. */
  readonly loaded: boolean;
  readonly folder: string | null;
  /** El navegador pide permiso otra vez para usar la carpeta. */
  readonly paused: boolean;
  readonly busy: boolean;
  /** Última copia, en la carpeta o en un archivo (ISO). */
  readonly last: string | null;
  readonly error: string | null;
}

export const COPY_EVERY_MS = 10 * 60_000;
const CHECK_EVERY_MS = 60_000;
const FIRST_CHECK_MS = 5_000;

const text = (e: unknown): string => (e instanceof Error ? e.message : String(e));

type Repository = Pick<BackupRepository, 'settings' | 'updateSettings' | 'signature' | 'create'>;

/** Una sola pestaña copia a la vez. */
async function exclusive(fn: () => Promise<void>): Promise<void> {
  if (typeof navigator === 'undefined' || !navigator.locks) return fn();
  await navigator.locks.request('elab-backup', fn);
}

export class AutoBackup {
  private state: BackupState = { supported: false, loaded: false, folder: null, paused: false, busy: false, last: null, error: null };
  private folder: BackupFolder | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly access: () => FolderAccess,
    private readonly repository: () => Repository,
    private readonly now: () => Date = () => new Date(),
  ) {}

  readonly get = (): BackupState => this.state;
  readonly subscribe = (cb: () => void): (() => void) => {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  };

  private set(patch: Partial<BackupState>): void {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }

  /** Recupera la carpeta de la última sesión. */
  async load(): Promise<void> {
    const access = this.access();
    this.set({ supported: access.supported });
    try {
      this.folder = access.supported ? await access.saved() : null;
      this.set({ folder: this.folder?.label ?? null, paused: this.folder !== null && !(await this.folder.ready(false)) });
      await this.refreshLast();
    } catch (e) {
      this.set({ error: text(e) });
    }
    this.set({ loaded: true });
  }

  private async refreshLast(): Promise<void> {
    const { lastFile, lastFolder } = await this.repository().settings();
    this.set({ last: [lastFile, lastFolder?.at].filter((d) => d !== undefined).sort((a, b) => a.localeCompare(b)).at(-1) ?? null });
  }

  /** Copia si toca: ha pasado un rato desde la última y hay cambios. */
  async tick(): Promise<void> {
    if (this.folder && !this.state.paused && !this.state.busy) await this.copy(false);
  }

  /** Elige la carpeta y hace la primera copia. Solo desde un clic. */
  async choose(): Promise<void> {
    try {
      const folder = await this.access().choose();
      if (!folder) return;
      this.folder = folder;
      await this.repository().updateSettings({ lastFolder: undefined });
      this.set({ folder: folder.label, paused: !(await folder.ready(true)), error: null });
      await this.tick();
    } catch (e) {
      this.set({ error: t('No se pudo usar la carpeta: {0}', { 0: text(e) }) });
    }
  }

  /** Vuelve a pedir permiso. Solo desde un clic. */
  async resume(): Promise<void> {
    try {
      const ready = (await this.folder?.ready(true)) ?? false;
      this.set({ paused: !ready, error: null });
      if (ready) await this.tick();
    } catch (e) {
      this.set({ error: t('No se pudo usar la carpeta: {0}', { 0: text(e) }) });
    }
  }

  /** Deja de copiar; las copias hechas se quedan en la carpeta. */
  async forget(): Promise<void> {
    try {
      await this.access().forget();
      this.folder = null;
      this.set({ folder: null, paused: false, error: null });
    } catch (e) {
      this.set({ error: text(e) });
    }
  }

  readonly copyNow = (): Promise<void> => this.copy(true);

  private async copy(force: boolean): Promise<void> {
    const { folder } = this;
    if (!folder) return;
    this.set({ busy: true });
    try {
      await exclusive(async () => {
        const repo = this.repository();
        // Se lee dentro del bloqueo: otra pestaña pudo acabar de copiar.
        const { device, lastFolder } = await repo.settings();
        const elapsed = lastFolder ? this.now().getTime() - Date.parse(lastFolder.at) : Infinity;
        // Un reloj atrasado (transcurrido negativo) no detiene las copias.
        if (!force && elapsed >= 0 && elapsed < COPY_EVERY_MS) return;
        const signature = await repo.signature();
        if (signature === null || (!force && signature === lastFolder?.signature)) return;
        const at = this.now();
        const created = await repo.create();
        await folder.write(backupName(at, device), created.blob);
        await repo.updateSettings({ lastFolder: { at: at.toISOString(), signature: created.signature } });
        for (const name of expiredBackups(await folder.list(), device)) await folder.remove(name);
      });
      await this.refreshLast();
      this.set({ error: null });
    } catch (e) {
      const paused = !(await folder.ready(false).catch(() => false));
      this.set({ paused, error: paused ? null : t('No se pudo hacer la copia automática: {0}', { 0: text(e) }) });
    } finally {
      this.set({ busy: false });
    }
  }

  /** Copias de la carpeta, de la más reciente a la más antigua. */
  async list(): Promise<BackupName[]> {
    return this.folder && !this.state.paused ? sortedBackups(await this.folder.list()) : [];
  }

  async read(name: string): Promise<Blob> {
    if (!this.folder) throw new Error(t('No hay ninguna carpeta elegida.'));
    return this.folder.read(name);
  }

  /** Guarda una copia en un archivo suelto. Null si la persona lo cancela. */
  async saveFile(save: (name: string, blob: Blob) => Promise<boolean> = saveToFile): Promise<{ readonly name: string; readonly projects: number } | null> {
    const at = this.now();
    const repo = this.repository();
    const { device } = await repo.settings();
    const created = await repo.create();
    const name = backupName(at, device);
    if (!(await save(name, created.blob))) return null;
    await repo.updateSettings({ lastFile: at.toISOString() });
    await this.refreshLast();
    return { name, projects: created.projects };
  }
}

async function saveToFile(name: string, blob: Blob): Promise<boolean> {
  if (isTauri()) return saveBackupAs(name, blob);
  downloadBlob(name, blob);
  return true;
}

export const autoBackup = new AutoBackup(folderAccess, backups);

/** Al arrancar la aplicación. */
export function startBackups(): void {
  void autoBackup.load().then(() => {
    setTimeout(() => void autoBackup.tick(), FIRST_CHECK_MS);
    setInterval(() => void autoBackup.tick(), CHECK_EVERY_MS);
  });
}

export const useBackup = (): BackupState => useSyncExternalStore(autoBackup.subscribe, autoBackup.get);
