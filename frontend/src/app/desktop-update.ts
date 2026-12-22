import { useSyncExternalStore } from 'react';
import { Channel, invoke, isTauri } from '@tauri-apps/api/core';
import { t } from './i18n';
import { APP_VERSION, parseReleases, releasesAfter, type Release } from './releases';
import { saveAllEditors } from './unsaved';

/**
 * Actualización de la versión de escritorio. El lado Rust (`desktop/src-tauri/src/update.rs`)
 * busca, descarga y verifica la firma; aquí se decide cuándo. Se busca al abrir y cada pocas
 * horas, pero nunca se instala sin permiso: reiniciar detiene la simulación en marcha.
 */
export interface UpdateState {
  /** Esta instalación sabe actualizarse (las compiladas a mano no). */
  readonly supported: boolean;
  readonly phase: 'idle' | 'checking' | 'current' | 'available' | 'downloading' | 'installing';
  readonly version: string | null;
  /** Novedades de todas las versiones entre la instalada y la nueva. */
  readonly releases: readonly Release[];
  /** Parte descargada, de 0 a 1; null si el servidor no dice el tamaño. */
  readonly progress: number | null;
  readonly error: string | null;
  /** La persona dejó el aviso para más tarde. */
  readonly dismissed: boolean;
}

/** Los comandos del lado Rust, sustituibles en las pruebas. */
export interface UpdateBackend {
  supported(): Promise<boolean>;
  check(): Promise<{ version: string; releases: unknown } | null>;
  download(onProgress: (p: { received: number; total: number | null }) => void): Promise<void>;
  install(): Promise<void>;
}

const tauriBackend: UpdateBackend = {
  supported: () => invoke('update_supported'),
  check: () => invoke('update_check'),
  download: (onProgress) => invoke('update_download', { onProgress: new Channel(onProgress) }),
  install: () => invoke('update_install'),
};

const text = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export class DesktopUpdater {
  private state: UpdateState = { supported: false, phase: 'idle', version: null, releases: [], progress: null, error: null, dismissed: false };
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly backend: UpdateBackend,
    private readonly saveAll: () => Promise<boolean> = saveAllEditors,
  ) {}

  readonly get = (): UpdateState => this.state;
  readonly subscribe = (cb: () => void): (() => void) => {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  };

  private set(patch: Partial<UpdateState>): void {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }

  /** Averigua si esta instalación se actualiza y, si es así, hace la primera búsqueda. */
  async start(): Promise<void> {
    const supported = await this.backend.supported().catch(() => false);
    this.set({ supported });
    if (supported) await this.check(false);
  }

  /**
   * Busca una versión nueva. La búsqueda periódica (`manual` false) calla los errores: sin
   * conexión, la aplicación funciona igual.
   */
  async check(manual: boolean): Promise<void> {
    const { phase, version: known } = this.state;
    if (phase === 'checking' || phase === 'downloading' || phase === 'installing') return;
    if (manual) this.set({ phase: 'checking', error: null });
    try {
      const found = await this.backend.check();
      // Mientras se buscaba pudo empezar una descarga.
      if (this.state.phase === 'downloading' || this.state.phase === 'installing') return;
      if (!found) {
        this.set({ phase: 'current', version: null, releases: [], error: null });
        return;
      }
      const dismissed = !manual && this.state.dismissed && known === found.version;
      this.set({ phase: 'available', version: found.version, releases: releasesAfter(parseReleases(found.releases), APP_VERSION), error: null, dismissed });
    } catch (e) {
      if (manual) this.set({ phase: known ? 'available' : 'idle', error: t('No se pudo buscar actualizaciones: {0}', { 0: text(e) }) });
    }
  }

  /** Descarga, guarda los proyectos abiertos, instala y reinicia. */
  async install(): Promise<void> {
    if (this.state.phase !== 'available') return;
    this.set({ phase: 'downloading', progress: null, error: null });
    try {
      await this.backend.download(({ received, total }) => {
        if (this.state.phase === 'downloading') this.set({ progress: total ? Math.min(1, received / total) : null });
      });
      this.set({ phase: 'installing' });
      if (!(await this.saveAll())) {
        this.set({ phase: 'available', error: t('Hay un proyecto abierto que no se pudo guardar. Resuélvelo en su pestaña y vuelve a actualizar.') });
        return;
      }
      await this.backend.install();
    } catch (e) {
      this.set({ phase: 'available', error: t('No se pudo actualizar: {0}', { 0: text(e) }) });
    }
  }

  readonly dismiss = (): void => this.set({ dismissed: true, error: null });
}

export const desktopUpdater = new DesktopUpdater(tauriBackend);

const FIRST_CHECK_MS = 3_000;
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

/** Al arrancar la aplicación de escritorio. En el navegador no hace nada. */
export function startDesktopUpdates(): void {
  if (!isTauri()) return;
  setTimeout(() => {
    void desktopUpdater.start().then(() => {
      if (desktopUpdater.get().supported) setInterval(() => void desktopUpdater.check(false), CHECK_EVERY_MS);
    });
  }, FIRST_CHECK_MS);
}

export const useDesktopUpdate = (): UpdateState => useSyncExternalStore(desktopUpdater.subscribe, desktopUpdater.get);
