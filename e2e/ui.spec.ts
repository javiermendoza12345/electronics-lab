import { expect, test } from '@playwright/test';
import { netlistText, newProject, watchConsole } from './helpers';

test('el tema oscuro se elige con el botón, se recuerda y no viola la CSP', async ({ page }) => {
  const problems = watchConsole(page);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  const html = page.locator('html');
  await expect(html).toHaveClass(/\blight\b/);
  await page.getByRole('button', { name: /^Tema del sistema/ }).click();
  await expect(html).toHaveClass(/\blight\b/);
  await page.getByRole('button', { name: /^Tema claro/ }).click();
  await expect(html).toHaveClass(/\bdark\b/);
  await page.reload();
  await expect(html).toHaveClass(/\bdark\b/);
  // El editor lleva el mismo selector y los mandos de la simulación en la barra de estado.
  await newProject(page, 'Tema');
  await expect(html).toHaveClass(/\bdark\b/);
  const bar = page.getByRole('contentinfo', { name: 'Barra de estado' });
  await expect(bar.getByRole('button', { name: 'Iniciar simulación' })).toBeEnabled();
  await expect(bar.getByRole('button', { name: 'Parar simulación' })).toBeDisabled();
  expect(problems).toEqual([]);
});

test('la vista realista y la de esquema dibujan el mismo circuito y no cambian la netlist', async ({ page }) => {
  const problems = watchConsole(page);
  const { place } = await newProject(page, 'Vistas');
  await place('Resistencia', -4, 0);
  await place('LED', 6, 0);
  const realistic = page.getByRole('button', { name: 'Vista realista' });
  const schematic = page.getByRole('button', { name: 'Vista de esquema' });
  await expect(realistic).toHaveAttribute('aria-pressed', 'true');
  const before = await netlistText(page);
  await schematic.click();
  await expect(schematic).toHaveAttribute('aria-pressed', 'true');
  expect(await netlistText(page)).toBe(before);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Vista de esquema' })).toHaveAttribute('aria-pressed', 'true');
  expect(problems).toEqual([]);
});

test('la biblioteca muestra miniaturas realistas en la vista realista y símbolos en la de esquema', async ({ page }) => {
  const problems = watchConsole(page);
  await newProject(page, 'Miniaturas');
  const library = page.getByRole('complementary', { name: 'Biblioteca de componentes' });
  const resistor = library.getByRole('button', { name: /^Resistencia/ });
  await expect(resistor.locator('img')).toHaveAttribute('src', /^data:image\/png/);
  // Todas, también la protoboard, tienen dibujo; ninguna añade un <canvas> fuera del lienzo.
  await expect(library.locator('img')).toHaveCount(await library.locator('button[aria-pressed]').count());
  await expect(library.locator('canvas')).toHaveCount(0);
  await page.getByRole('button', { name: 'Vista de esquema' }).click();
  await expect(library.locator('img')).toHaveCount(0);
  await expect(resistor.locator('svg')).toBeVisible();
  expect(problems).toEqual([]);
});

test('la barra del editor nunca se sale de la pantalla: con poco ancho baja a otra fila', async ({ page }) => {
  for (const width of [1280, 1024, 768]) {
    await page.setViewportSize({ width, height: 800 });
    await newProject(page, `Transmisor y receptor de AM ${width}`);
    const exportBox = await page.getByRole('button', { name: 'Exportar' }).boundingBox();
    if (!exportBox) throw new Error(`Exportar no se ve a ${width} px`);
    expect(exportBox.x + exportBox.width, `Exportar a ${width} px`).toBeLessThanOrEqual(width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `ancho de la página a ${width} px`).toBeLessThanOrEqual(width);
  }
});

test('el número de versión abre las novedades y avisa después de actualizar', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/');
  const version = page.getByRole('button', { name: /^Versión \d+\.\d+\.\d+/ });
  // En la primera visita no hay nada que avisar.
  await expect(version).not.toContainText('Novedades');
  await page.evaluate(() => localStorage.setItem('elab.seenVersion', '0.0.1'));
  await page.reload();
  await expect(version).toContainText('Novedades');
  await version.click();
  const dialog = page.getByRole('dialog', { name: 'Novedades' });
  await expect(dialog.getByRole('heading', { name: /Versión 0\.1\.0/ })).toBeVisible();
  // Buscar actualizaciones solo existe en la aplicación de escritorio.
  await expect(dialog.getByRole('button', { name: 'Buscar actualizaciones' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(version).not.toContainText('Novedades');
  expect(problems).toEqual([]);
});
