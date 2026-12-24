import { expect, test } from '@playwright/test';
import { newProject, watchConsole } from './helpers';

// Ventana de un portátil con la pantalla ampliada al 150 %.
test.use({ viewport: { width: 1280, height: 660 } });

test('el lienzo se amplía con la rueda, el teclado y los botones, y se mueve con el botón derecho', async ({ page }) => {
  const problems = watchConsole(page);
  await newProject(page, 'Zoom E2E');
  const canvas = page.getByTestId('circuit-canvas');
  const box = await canvas.boundingBox();
  if (!box) throw new Error('sin lienzo');
  const center = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
  const status = canvas.getByText(/ %$/);
  const percent = async () => Number(/(\d+) %/.exec(await status.innerText())?.[1]);

  await expect.poll(percent).toBe(150);
  await page.mouse.move(center.x, center.y);
  await page.mouse.wheel(0, -100);
  await expect.poll(percent).toBe(174);
  await page.mouse.wheel(0, 100);
  await expect.poll(percent).toBe(150);

  await page.keyboard.press('+');
  await expect.poll(percent).toBe(188);
  await page.keyboard.press('-');
  await expect.poll(percent).toBe(150);
  await page.getByRole('button', { name: 'Acercar (+)' }).click();
  await expect.poll(percent).toBe(188);
  await page.getByRole('button', { name: 'Alejar (−)' }).click();
  await expect.poll(percent).toBe(150);

  // Con el botón derecho se arrastra la vista: el origen se va 150 px (10 unidades) a la derecha.
  await page.mouse.move(center.x, center.y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(center.x + 150, center.y, { steps: 5 });
  await page.mouse.up({ button: 'right' });
  await page.mouse.move(center.x + 1, center.y);
  await page.mouse.move(center.x, center.y);
  await expect(status).toHaveText(/^x -10 +y 0/);
  expect(problems).toEqual([]);
});
