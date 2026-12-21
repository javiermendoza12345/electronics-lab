import { verifyProject } from '@elab/academy';
import { CHALLENGES } from '@elab/content/practice';
import { describe, expect, it } from 'vitest';
import { componentOptions, newRow, rowToCheck } from './check-builder';

const divisor = CHALLENGES.find((c) => c.id === 'divisor-3v3')!;
const blink = CHALLENGES.find((c) => c.id === 'parpadeo-a-2-hz')!;

describe('comprobaciones del modo profesor', () => {
  it('ofrece solo las piezas que encajan con cada comprobación', () => {
    expect(componentOptions(divisor.start, 'reading').map((c) => c.ref)).toEqual(['VM1']);
    expect(componentOptions(divisor.start, 'led')).toEqual([]);
    expect(componentOptions(blink.start, 'blink').map((c) => c.id)).toEqual(['led1']);
  });

  it('una lectura con prefijos se convierte en comprobación y corrige el proyecto', () => {
    const check = rowToCheck({ ...newRow('reading', 'vm1'), min: '3,2', max: '3,4' }, divisor.start);
    expect(check).toMatchObject({ kind: 'reading', component: 'vm1', range: { min: 3.2, max: 3.4 } });
    if (typeof check === 'string') return;
    expect(verifyProject(divisor.start, [check])[0]?.ok).toBe(false);
    expect(verifyProject(divisor.solve(divisor.start), [check])[0]?.ok).toBe(true);
  });

  it('explica qué falta en una fila incompleta', () => {
    expect(rowToCheck(newRow('reading'), divisor.start)).toBe('elige la pieza');
    expect(rowToCheck({ ...newRow('reading', 'vm1'), min: '5' }, divisor.start)).toBe('escribe el mínimo y el máximo');
    expect(rowToCheck({ ...newRow('truth', 'py'), text: '011' }, null)).toMatch(/columna/);
  });

  it('el parpadeo se mide en el proyecto de Arduino', { timeout: 60_000 }, () => {
    const check = rowToCheck({ ...newRow('blink', 'led1'), min: '1,8', max: '2,2' }, blink.start);
    if (typeof check === 'string') throw new Error(check);
    expect(verifyProject(blink.start, [check])[0]?.ok).toBe(false);
    expect(verifyProject(blink.solve(blink.start), [check])[0]?.ok).toBe(true);
  });
});
