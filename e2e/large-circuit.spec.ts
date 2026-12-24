import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { watchConsole } from './helpers';

/**
 * Con cientos de piezas el lienzo solo dibuja las que están cerca de lo que se ve, y mueve una
 * imagen mientras dura el gesto. Nada de eso debe notarse al seleccionar ni al exportar.
 */

const COLUMNS = 20;
const ROWS = 10;
const STEP = { x: 12, y: 6 };

/** Una tabla de resistencias en serie: R1 arriba a la izquierda y R200 abajo a la derecha. */
function resistorTable(): string {
  const components = Array.from({ length: COLUMNS * ROWS }, (_, i) => ({
    id: `r${i + 1}`,
    typeId: 'passive.resistor',
    typeVersion: 1,
    ref: `R${i + 1}`,
    position: { x: (i % COLUMNS) * STEP.x, y: Math.floor(i / COLUMNS) * STEP.y },
    rotation: 0,
    flipped: false,
    props: { resistance: 1000 },
  }));
  const wires = components.slice(1).map((c, i) => ({ id: `w${i + 1}`, from: { componentId: `r${i + 1}`, pinId: '2' }, to: { componentId: c.id, pinId: '1' }, points: [] }));
  const now = '2026-12-22T00:00:00.000Z';
  return JSON.stringify({
    format: 'elab.project',
    formatVersion: 1,
    app: { name: 'Electronics Lab', version: '0.1.0' },
    exportedAt: now,
    project: { id: 'tabla', name: 'Tabla de resistencias', kind: 'analog', circuit: { components, wires, junctions: [], labels: [] }, simulation: { analysis: 'op' }, createdAt: now, updatedAt: now },
  });
}

/** Píxeles de la imagen exportada que no son fondo. */
async function exportedInk(page: Page): Promise<number> {
  await page.getByRole('button', { name: 'Guardar imagen' }).click();
  const [png] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: /PNG/ }).click()]);
  const data = (await readFile(await png.path())).toString('base64');
  return page.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    // Todas a la misma escala, para poder compararlas.
    canvas.width = 1000;
    canvas.height = 300;
    const ctx = canvas.getContext('2d');
    if (!ctx) return 0;
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const { data: px } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    let ink = 0;
    for (let i = 0; i < px.length; i += 4) if ((px[i] ?? 0) + (px[i + 1] ?? 0) + (px[i + 2] ?? 0) < 700) ink++;
    return ink;
  }, data);
}

test('un circuito grande se recorre, se selecciona y se exporta entero', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/');
  await page.getByTestId('import-input').setInputFiles({ name: 'tabla.elab.json', mimeType: 'application/json', buffer: Buffer.from(resistorTable()) });
  await page.getByRole('link', { name: /Tabla de resistencias/ }).click();
  const canvas = page.getByTestId('circuit-canvas');
  await expect(canvas.locator('canvas').first()).toBeVisible();
  await page.waitForTimeout(300); // encuadre inicial
  const whole = await exportedInk(page);
  expect(whole).toBeGreaterThan(1000);

  const box = await canvas.boundingBox();
  if (!box) throw new Error('sin lienzo');
  const center = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
  await page.mouse.move(center.x, center.y);
  await page.keyboard.down('Control');
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -200);
  await page.keyboard.up('Control');

  /** Punto del esquema bajo el centro del lienzo y píxeles por unidad. */
  const where = async () => {
    await page.mouse.move(center.x + 1, center.y);
    await page.mouse.move(center.x, center.y);
    const text = await canvas.getByText(/^x -?\d+/).innerText();
    const [x = 0, y = 0, percent = 0] = (text.match(/-?\d+/g) ?? []).map(Number);
    return { x, y, scale: percent / 10 };
  };

  // Hasta la última pieza, que empieza muy lejos de lo que se ve, y clic sin esperar a que se asiente.
  const target = { x: (COLUMNS - 1) * STEP.x + 3, y: (ROWS - 1) * STEP.y };
  await expect.poll(async () => (await where()).scale).toBeGreaterThan(10);
  const from = await where();
  await page.keyboard.down('Shift');
  for (let i = 0; i < 10; i++) await page.mouse.wheel(((target.x - from.x) * from.scale) / 10, ((target.y - from.y) * from.scale) / 10);
  await page.keyboard.up('Shift');
  await expect.poll(async () => (await where()).x).toBeGreaterThan(target.x - 3);
  await page.mouse.click(center.x, center.y);
  await expect(page.getByRole('complementary', { name: 'Propiedades y netlist' }).getByLabel('Referencia')).toHaveValue('R200');

  // La imagen incluye también lo que ahora queda fuera de la vista.
  await page.keyboard.press('Escape');
  await page.mouse.click(center.x, center.y + 60);
  const zoomed = await exportedInk(page);
  expect(Math.abs(zoomed - whole) / whole).toBeLessThan(0.05);
  expect(problems).toEqual([]);
});
