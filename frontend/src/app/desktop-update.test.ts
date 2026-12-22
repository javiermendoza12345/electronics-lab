import { describe, expect, it, vi } from 'vitest';
import { DesktopUpdater, type UpdateBackend } from './desktop-update';

const NEW = { version: '99.0.0', releases: [{ version: '99.0.0', date: '2030-01-01', changes: [{ es: 'Algo', en: 'Something' }] }, { version: '0.0.1', date: '2020-01-01', changes: [] }] };

function backend(over: Partial<UpdateBackend> = {}) {
  return {
    supported: vi.fn(() => Promise.resolve(true)),
    check: vi.fn((): Promise<typeof NEW | null> => Promise.resolve(NEW)),
    download: vi.fn((cb: (p: { received: number; total: number | null }) => void) => {
      cb({ received: 5, total: 10 });
      return Promise.resolve();
    }),
    install: vi.fn(() => Promise.resolve()),
    ...over,
  };
}
const saved = () => Promise.resolve(true);

describe('actualización de escritorio', () => {
  it('no busca nada si la instalación no se actualiza sola', async () => {
    const b = backend({ supported: () => Promise.resolve(false) });
    const u = new DesktopUpdater(b, saved);
    await u.start();
    expect(u.get().supported).toBe(false);
    expect(b.check).not.toHaveBeenCalled();
  });

  it('avisa con las novedades posteriores a la versión instalada', async () => {
    const u = new DesktopUpdater(backend(), saved);
    await u.start();
    expect(u.get()).toMatchObject({ phase: 'available', version: '99.0.0' });
    expect(u.get().releases.map((r) => r.version)).toEqual(['99.0.0']);
  });

  it('guarda los proyectos después de descargar y antes de instalar', async () => {
    const order: string[] = [];
    const b = backend({
      download: () => Promise.resolve(void order.push('descargar')),
      install: () => Promise.resolve(void order.push('instalar')),
    });
    const u = new DesktopUpdater(b, () => Promise.resolve(order.push('guardar') > 0));
    await u.start();
    await u.install();
    expect(order).toEqual(['descargar', 'guardar', 'instalar']);
    expect(u.get().phase).toBe('installing');
  });

  it('no instala si un proyecto no se pudo guardar', async () => {
    const b = backend();
    const u = new DesktopUpdater(b, () => Promise.resolve(false));
    await u.start();
    await u.install();
    expect(b.install).not.toHaveBeenCalled();
    expect(u.get().phase).toBe('available');
    expect(u.get().error).toMatch(/no se pudo guardar/);
  });

  it('un fallo de descarga se explica y se puede reintentar', async () => {
    const u = new DesktopUpdater(backend({ download: () => Promise.reject('firma no válida') }), saved);
    await u.start();
    await u.install();
    expect(u.get()).toMatchObject({ phase: 'available', error: 'No se pudo actualizar: firma no válida' });
  });

  it('sin conexión calla en la búsqueda periódica y lo dice en la manual', async () => {
    const u = new DesktopUpdater(backend({ check: () => Promise.reject(new Error('sin red')) }), saved);
    await u.start();
    expect(u.get()).toMatchObject({ phase: 'idle', error: null });
    await u.check(true);
    expect(u.get()).toMatchObject({ phase: 'idle', error: 'No se pudo buscar actualizaciones: sin red' });
  });

  it('«Más tarde» calla esa versión hasta que se busca a mano', async () => {
    const u = new DesktopUpdater(backend(), saved);
    await u.start();
    u.dismiss();
    await u.check(false);
    expect(u.get().dismissed).toBe(true);
    await u.check(true);
    expect(u.get().dismissed).toBe(false);
  });
});
