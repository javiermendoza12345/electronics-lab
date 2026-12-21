import { importProjectFile } from '@elab/schema';
import { describe, expect, it } from 'vitest';
import { resolvePins } from '../../app/catalog';
import { encodeShare } from '../../app/share';
import { decodeCollection, encodeCollection, proposalUrl } from './collection';
import { COMMUNITY, communityFiles, searchCircuits } from './community';

describe('galería de la comunidad', () => {
  it('todas las entradas son válidas', () => {
    expect(COMMUNITY.length).toBeGreaterThan(0);
    expect(COMMUNITY).toHaveLength(Object.keys(communityFiles).length);
    for (const c of COMMUNITY) {
      expect(c.author, c.id).not.toBe('');
      expect(c.description, c.id).not.toBe('');
      expect(c.tags.length, c.id).toBeGreaterThan(0);
    }
  });

  it.each(Object.entries(communityFiles))('%s se importa sin avisos y con su huella intacta', async (_path, raw) => {
    const result = await importProjectFile(JSON.stringify((raw as { project: unknown }).project), { resolvePins });
    expect(result).toMatchObject({ ok: true, warnings: [] });
  });

  it('busca sin acentos, por palabras y por etiqueta', () => {
    expect(searchCircuits(COMMUNITY, 'RADIO fm', null).map((c) => c.id)).toContain('radio-am-fm');
    expect(searchCircuits(COMMUNITY, 'sintonia', null)).toHaveLength(1);
    expect(searchCircuits(COMMUNITY, '', 'filtros').every((c) => c.tags.includes('filtros'))).toBe(true);
    expect(searchCircuits(COMMUNITY, 'zzz', null)).toEqual([]);
  });
});

describe('colecciones por enlace', () => {
  const projects = COMMUNITY.slice(0, 2).map((c) => c.project);

  it('ida y vuelta', async () => {
    const payload = await encodeCollection({ title: ' Mis radios ', author: 'Ana', description: '', projects });
    const back = await decodeCollection(payload, { resolvePins });
    expect(back).toMatchObject({ ok: true, value: { title: 'Mis radios', author: 'Ana' } });
    if (back.ok) expect(back.value.projects).toEqual(projects);
  });

  it('rechaza enlaces rotos, ajenos y proyectos no válidos', async () => {
    const make = (doc: unknown) => encodeShare(JSON.stringify(doc)).then((p) => decodeCollection(p, { resolvePins }));
    expect((await decodeCollection('abc')).ok).toBe(false);
    expect((await make({ format: 'otro' })).ok).toBe(false);
    expect((await make({ format: 'electronics-lab/coleccion', version: 1, projects: [] })).ok).toBe(false);
    expect((await make({ format: 'electronics-lab/coleccion', version: 1, title: 'x', projects: [{ a: 1 }] })).ok).toBe(false);
  });

  it('la propuesta lleva el enlace si cabe y, si no, pide adjuntar el archivo', () => {
    const info = { title: 'Luz & sonido', author: '', description: 'd' };
    const short = proposalUrl(info, 'https://x.io/#/compartir/abc');
    expect(short.attach).toBe(false);
    expect(new URL(short.url).searchParams.get('body')).toContain('https://x.io/#/compartir/abc');
    expect(new URL(short.url).searchParams.get('title')).toBe('Galería: Luz & sonido');
    const long = proposalUrl(info, `https://x.io/#/compartir/${'a'.repeat(9000)}`);
    expect(long.attach).toBe(true);
    expect(long.url.length).toBeLessThan(7500);
  });
});
