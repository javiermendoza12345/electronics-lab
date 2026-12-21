import { expect, test, type Page } from '@playwright/test';
import { gridMapper, netLines, nextFrames, watchConsole } from './helpers';

/** Tableta: los toques sustituyen al ratón y dos dedos amplían el lienzo. */
test.use({ hasTouch: true });

/** Dos dedos que se separan desde el centro del lienzo (eventos táctiles reales por CDP). */
async function pinchOut(page: Page, cx: number, cy: number) {
  const cdp = await page.context().newCDPSession(page);
  const touch = (dx: number) => [
    { x: cx - dx, y: cy, id: 1 },
    { x: cx + dx, y: cy, id: 2 },
  ];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: touch(20) });
  for (const dx of [30, 45, 60, 80]) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: touch(dx) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

test('con el dedo se colocan piezas, se cablean y se amplía con dos dedos', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/');
  await page.getByLabel('Nombre del nuevo circuito').fill('Táctil E2E');
  await page.getByRole('button', { name: 'Nuevo proyecto' }).click();
  const canvas = page.getByTestId('circuit-canvas');
  await expect(canvas.locator('canvas').first()).toBeVisible();
  await page.waitForTimeout(200);
  const at = await gridMapper(page);
  const tap = async (x: number, y: number) => {
    const p = at(x, y);
    await nextFrames(page);
    await page.touchscreen.tap(p.x, p.y);
  };

  // Tocar una pieza de la biblioteca y luego el lienzo la coloca.
  for (const x of [-10, 4]) {
    await page.getByRole('button', { name: /^Resistencia/ }).first().tap();
    await tap(x, -6);
  }
  // Tocar un pin y luego otro tiende un cable.
  await tap(-4, -6);
  await tap(4, -6);
  await expect.poll(() => netLines(page)).toContainEqual(expect.stringMatching(/^N\d+: R1\.2, R2\.1$/));

  // Pellizcar amplía: el indicador de zoom pasa del 150 %.
  const box = await canvas.boundingBox();
  if (!box) throw new Error('sin lienzo');
  const zoom = canvas.getByText(/\d+ %/);
  await expect(zoom).toContainText('150 %');
  await pinchOut(page, box.x + box.width / 2, box.y + box.height / 2);
  await expect.poll(async () => Number((await zoom.innerText()).match(/(\d+) %/)?.[1])).toBeGreaterThan(300);

  expect(problems).toEqual([]);
});
