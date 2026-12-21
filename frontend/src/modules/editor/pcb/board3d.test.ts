import { createCatalog } from '@elab/catalog';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildBoard3D, disposeBoard3D, resistorBands } from './board3d';
import { pcbLayout } from './layout';
import { multivibrator } from './pcb.test';

const catalog = createCatalog();

describe('placa en 3D', () => {
  it('código de colores de las resistencias', () => {
    expect(resistorBands(4700)).toEqual(['#facc15', '#7c3aed', '#dc2626', '#d4af37']); // amarillo, violeta, rojo, oro
    expect(resistorBands(1000)).toEqual(['#7c3f00', '#000000', '#dc2626', '#d4af37']); // marrón, negro, rojo
    expect(resistorBands(4.7)[2]).toBe('#d4af37'); // multiplicador oro (×0,1)
    expect(resistorBands(47_000)[2]).toBe('#f97316'); // naranja (×1000)
  });

  it('la escena tiene la placa con sus agujeros, el cobre y cada pieza', () => {
    const layout = pcbLayout(multivibrator(), (t) => catalog.get(t));
    const { group, size } = buildBoard3D(layout);
    const meshes: THREE.Mesh[] = [];
    group.traverse((o) => o instanceof THREE.Mesh && meshes.push(o));
    // Placa + pistas + pads + piezas: muchas más mallas que pads.
    expect(meshes.length).toBeGreaterThan(layout.pads.length * 2 + layout.traces.length);
    const box = new THREE.Box3().setFromObject(group);
    expect(box.max.y).toBeGreaterThan(6); // los condensadores de disco van de pie
    expect(box.min.y).toBeLessThan(-1.6); // las patillas atraviesan la placa
    expect(size.width).toBeCloseTo(layout.board.width * 2.54);
    disposeBoard3D(group);
  });
});
