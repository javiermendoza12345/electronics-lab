import { describe, expect, it, vi } from 'vitest';
import type { BackupSettings } from '../storage/db';
import { AutoBackup, COPY_EVERY_MS } from './backup';
import { backupName, expiredBackups, parseBackupName, type BackupFolder } from './backup-folder';

function setup(options: { granted?: boolean; saved?: boolean } = {}) {
  let now = new Date(2026, 11, 22, 9, 30, 0).getTime();
  let granted = options.granted ?? true;
  const files = new Map<string, Blob>();
  const folder: BackupFolder = {
    label: 'Copias',
    ready: (ask) => Promise.resolve((granted ||= ask)),
    list: () => Promise.resolve([...files.keys()]),
    write: vi.fn((name: string, blob: Blob) => Promise.resolve(void files.set(name, blob))),
    read: (name) => Promise.resolve(files.get(name)!),
    remove: (name) => Promise.resolve(void files.delete(name)),
  };
  let settings: BackupSettings = { id: 'settings', device: 'abc123' };
  const store = { signature: 'uno' as string | null };
  const repository = {
    settings: () => Promise.resolve(settings),
    updateSettings: (patch: object) => Promise.resolve(void (settings = { ...settings, ...patch })),
    signature: () => Promise.resolve(store.signature),
    create: () => Promise.resolve({ blob: new Blob(['x']), projects: 2, signature: store.signature ?? '' }),
  };
  const access = { supported: true, saved: () => Promise.resolve(options.saved === false ? null : folder), choose: () => Promise.resolve(folder), forget: () => Promise.resolve() };
  const auto = new AutoBackup(() => access, () => repository, () => new Date(now));
  return { auto, files, folder, store, revoke: () => (granted = false), wait: (ms: number) => (now += ms) };
}

describe('nombres y limpieza de copias', () => {
  it('el nombre lleva fecha local y equipo, y se reconoce', () => {
    const name = backupName(new Date(2026, 0, 5, 7, 8, 9), 'abc123');
    expect(name).toBe('electronics-lab-2026-01-05-070809-abc123.elab.gz');
    expect(parseBackupName(name)).toEqual({ name, day: '2026-01-05', time: '070809', device: 'abc123' });
    expect(parseBackupName('fotos.elab.gz')).toBeNull();
  });

  it('quedan las 10 últimas y una por día de 30 días; las de otro equipo no se tocan', () => {
    const own: string[] = [];
    for (let day = 0; day < 40; day++) for (const hour of [9, 12, 18]) own.push(backupName(new Date(2026, 5, 1 + day, hour), 'abc123'));
    const other = own.map((n) => n.replace('abc123', 'zzz999'));
    const gone = new Set(expiredBackups([...own, ...other, 'notas.txt'], 'abc123'));
    expect([...gone].every((n) => own.includes(n))).toBe(true);
    const kept = own.filter((n) => !gone.has(n));
    expect(kept.slice(-10)).toEqual(own.slice(-10));
    expect(new Set(kept.map((n) => parseBackupName(n)!.day)).size).toBe(30);
    // Tres días enteros y uno a medias entran en las 10 últimas; de los demás, solo la de las 18.
    expect(kept.slice(0, -10).every((n) => n.includes('-180000-'))).toBe(true);
    expect(expiredBackups(own.slice(0, 10), 'abc123')).toEqual([]);
  });
});

describe('copia automática', () => {
  it('copia al empezar y después solo si pasó un rato y algo cambió', async () => {
    const s = setup();
    await s.auto.load();
    expect(s.auto.get()).toMatchObject({ folder: 'Copias', paused: false, last: null, loaded: true });
    await s.auto.tick();
    expect(s.files.size).toBe(1);
    expect(s.auto.get().last).not.toBeNull();
    s.store.signature = 'dos';
    await s.auto.tick();
    expect(s.files.size).toBe(1);
    s.wait(COPY_EVERY_MS);
    await s.auto.tick();
    expect(s.files.size).toBe(2);
    s.wait(COPY_EVERY_MS);
    await s.auto.tick();
    expect(s.files.size).toBe(2);
    await s.auto.copyNow();
    expect(s.files.size).toBe(3);
  });

  it('nunca copia un almacén vacío', async () => {
    const s = setup();
    s.store.signature = null;
    await s.auto.load();
    await s.auto.tick();
    await s.auto.copyNow();
    expect(s.files.size).toBe(0);
  });

  it('sin permiso queda en pausa hasta que la persona lo da', async () => {
    const s = setup({ granted: false });
    await s.auto.load();
    expect(s.auto.get().paused).toBe(true);
    await s.auto.tick();
    expect(s.files.size).toBe(0);
    await s.auto.resume();
    expect(s.auto.get().paused).toBe(false);
    expect(s.files.size).toBe(1);
  });

  it('un fallo al escribir se enseña y se reintenta; perder el permiso pone la pausa', async () => {
    const s = setup();
    await s.auto.load();
    vi.mocked(s.folder.write).mockRejectedValueOnce(new Error('disco lleno'));
    await s.auto.tick();
    expect(s.auto.get().error).toContain('disco lleno');
    expect(s.auto.get().busy).toBe(false);
    await s.auto.tick();
    expect(s.auto.get().error).toBeNull();
    expect(s.files.size).toBe(1);
    s.revoke();
    vi.mocked(s.folder.write).mockRejectedValueOnce(new Error('NotAllowed'));
    await s.auto.copyNow();
    expect(s.auto.get()).toMatchObject({ paused: true, error: null });
  });

  it('elegir una carpeta copia en el acto, y dejar de copiar conserva lo copiado', async () => {
    const s = setup({ saved: false });
    await s.auto.load();
    expect(s.auto.get().folder).toBeNull();
    await s.auto.choose();
    expect(s.files.size).toBe(1);
    await s.auto.forget();
    s.store.signature = 'dos';
    s.wait(COPY_EVERY_MS);
    await s.auto.tick();
    expect(s.auto.get().folder).toBeNull();
    expect(s.files.size).toBe(1);
  });

  it('el archivo suelto cuenta como última copia solo si se guardó', async () => {
    const s = setup({ saved: false });
    await s.auto.load();
    expect(await s.auto.saveFile(() => Promise.resolve(false))).toBeNull();
    expect(s.auto.get().last).toBeNull();
    expect(await s.auto.saveFile(() => Promise.resolve(true))).toMatchObject({ projects: 2 });
    expect(s.auto.get().last).not.toBeNull();
  });
});
