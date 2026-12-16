import { afterEach, describe, expect, it } from 'vitest';
import { ProjectEvents, asChange, type ProjectChange } from './events';

const opened: ProjectEvents[] = [];
const bus = (name: string | null) => {
  const e = new ProjectEvents(name);
  opened.push(e);
  return e;
};

afterEach(() => {
  for (const e of opened.splice(0)) e.close();
});

const saved: ProjectChange = { type: 'saved', id: 'p1', name: 'Divisor', kind: 'analog', updatedAt: '2026-12-16T10:00:00.000Z', origin: 'tab-a' };

describe('avisos de cambios en los proyectos', () => {
  it('llegan a esta pestaña y a las demás del navegador', async () => {
    const a = bus('test-events');
    const b = bus('test-events');
    const here: ProjectChange[] = [];
    const there: ProjectChange[] = [];
    a.subscribe((c) => here.push(c));
    const got = new Promise<void>((resolve) =>
      b.subscribe((c) => {
        there.push(c);
        resolve();
      }),
    );
    a.emit(saved);
    await got;
    expect(here).toEqual([saved]);
    expect(there).toEqual([saved]);
  });

  it('sin BroadcastChannel solo avisa dentro de la pestaña', () => {
    const a = bus(null);
    const seen: ProjectChange[] = [];
    const off = a.subscribe((c) => seen.push(c));
    a.emit({ type: 'removed', id: 'p1' });
    off();
    a.emit({ type: 'removed', id: 'p2' });
    expect(seen).toEqual([{ type: 'removed', id: 'p1' }]);
  });

  it('descarta mensajes ajenos o mal formados', () => {
    expect(asChange(saved)).toEqual(saved);
    expect(asChange({ type: 'removed', id: 'x' })).toEqual({ type: 'removed', id: 'x' });
    expect(asChange(null)).toBeNull();
    expect(asChange('hola')).toBeNull();
    expect(asChange({ type: 'saved', id: 'x' })).toBeNull();
    expect(asChange({ ...saved, kind: 'otro' })).toBeNull();
    expect(asChange({ ...saved, type: 'borrar-todo' })).toBeNull();
    // Un origen que no es texto se ignora (el aviso vale, pero como de otro).
    expect(asChange({ ...saved, origin: 42 })).toEqual({ type: 'saved', id: 'p1', name: 'Divisor', kind: 'analog', updatedAt: saved.updatedAt });
  });
});
