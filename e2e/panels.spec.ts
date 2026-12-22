import { expect, test } from '@playwright/test';
import { newProject, watchConsole } from './helpers';

/** Los paneles del editor se contraen para dar más lienzo y lo recuerdan al recargar. */
test('contraer y desplegar los paneles del editor', async ({ page }) => {
  const problems = watchConsole(page);
  await newProject(page, 'Paneles E2E');
  const canvas = page.getByTestId('circuit-canvas');
  const before = await canvas.boundingBox();

  await page.getByRole('button', { name: 'Ocultar componentes (Ctrl+B)' }).click();
  await expect(page.getByLabel('Buscar componente')).toHaveCount(0);
  await page.getByRole('button', { name: 'Ocultar resultados (Ctrl+J)' }).click();
  await page.getByRole('button', { name: 'Ocultar barra lateral (Ctrl+Alt+B)' }).click();
  await expect(page.getByRole('region', { name: 'Netlist' })).toHaveCount(0);
  // La barra de análisis sigue a mano con los resultados ocultos.
  await expect(page.getByRole('button', { name: 'Simular' })).toBeVisible();

  await expect.poll(async () => (await canvas.boundingBox())?.width ?? 0).toBeGreaterThan((before?.width ?? 0) + 400);
  await expect.poll(async () => (await canvas.boundingBox())?.height ?? 0).toBeGreaterThan((before?.height ?? 0) + 150);

  // El estado se guarda en el navegador.
  await page.reload();
  await expect(page.getByRole('button', { name: 'Mostrar componentes' })).toBeVisible();

  // Atajos de teclado: modo foco despliega todo de nuevo.
  await page.getByTestId('circuit-canvas').click();
  await page.keyboard.press('Control+Shift+F');
  await expect(page.getByLabel('Buscar componente')).toBeVisible();
  await expect(page.getByText('Sin problemas de conexión.').or(page.getByText('Coloca componentes'))).toBeVisible();
  await page.keyboard.press('Control+b');
  await expect(page.getByLabel('Buscar componente')).toHaveCount(0);
  await page.keyboard.press('Control+b');

  // Secciones de la barra derecha.
  await page.getByRole('button', { name: /^Netlist/ }).click();
  await expect(page.getByRole('button', { name: /^Netlist/ })).toHaveAttribute('aria-expanded', 'false');
  await page.getByRole('button', { name: /^Netlist/ }).click();
  expect(problems).toEqual([]);
});

test.describe('portátil con la pantalla ampliada', () => {
  test.use({ viewport: { width: 1280, height: 660 } });

  test('el lienzo se queda con la mayor parte de la ventana y los paneles siguen a mano', async ({ page }) => {
    const problems = watchConsole(page);
    const { place, at } = await newProject(page, 'Ventana baja E2E');
    const canvas = page.getByTestId('circuit-canvas');
    const size = await canvas.boundingBox();
    expect((size?.width ?? 0) * (size?.height ?? 0)).toBeGreaterThan(1280 * 660 * 0.55);

    // Doble clic en una pieza: sus propiedades, encima del lienzo y sin encogerlo.
    await place('Resistencia', 0, 0);
    await page.keyboard.press('Escape');
    const p = at(3, 0); // el cuerpo, entre los dos pines
    await page.mouse.dblclick(p.x, p.y);
    const sidebar = page.getByRole('complementary', { name: 'Propiedades y netlist' });
    await expect(sidebar.getByLabel('Referencia')).toHaveValue('R1');
    expect((await canvas.boundingBox())?.width).toBe(size?.width);
    await sidebar.getByRole('button', { name: 'Cerrar el panel' }).click();
    await expect(sidebar).toHaveCount(0);

    // La biblioteca contraída se abre sobre el lienzo y se cierra al elegir una pieza.
    await page.getByRole('button', { name: 'Ocultar componentes (Ctrl+B)' }).click();
    await page.getByRole('button', { name: 'Mostrar componentes' }).click();
    const library = page.getByRole('complementary', { name: 'Biblioteca de componentes' });
    await library.getByRole('button', { name: /^Fusible/ }).click();
    await expect(library).toHaveCount(0);
    await expect(page.getByText('Clic para colocar Fusible')).toBeVisible();
    await page.keyboard.press('Escape');

    // También se puede arrastrar una pieza desde el panel abierto encima.
    await page.getByRole('button', { name: 'Mostrar componentes' }).click();
    await library.getByRole('button', { name: 'LED', exact: true }).dragTo(canvas, { targetPosition: { x: 700, y: 120 } });
    await expect(library).toHaveCount(0);
    await expect(page.getByText('2 comp. · 0 cables')).toBeVisible();

    // Los resultados se abren solos al simular; cerrados a mano, se quedan cerrados.
    await page.getByRole('button', { name: 'Simular', exact: true }).click();
    await page.getByRole('button', { name: 'Ocultar resultados (Ctrl+J)' }).click();
    await page.getByRole('button', { name: 'Simular', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Mostrar resultados (Ctrl+J)' })).toBeVisible();
    expect(problems).toEqual([]);
  });
});

test('el borde de un panel se arrastra para cambiar su tamaño y se recuerda', async ({ page }) => {
  await newProject(page, 'Bordes E2E');
  const library = page.getByRole('complementary', { name: 'Biblioteca de componentes' });
  const width = async () => Math.round((await library.boundingBox())?.width ?? 0);
  const automatic = await width();
  const edge = page.getByRole('button', { name: 'Cambiar el ancho de la biblioteca' });
  const box = await edge.boundingBox();
  if (!box) throw new Error('sin borde');
  await page.mouse.move(box.x + box.width / 2, box.y + 300);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 100, box.y + 300, { steps: 4 });
  await page.mouse.up();
  await expect.poll(width).toBe(automatic + 100);
  await page.reload();
  await expect.poll(width).toBe(automatic + 100);
  await edge.press('ArrowLeft');
  await expect.poll(width).toBe(automatic + 84);
  await edge.dblclick({ position: { x: 4, y: 300 } });
  await expect.poll(width).toBe(automatic);
});
