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
  await expect(page.getByRole('button', { name: 'Mostrar componentes (Ctrl+B)' })).toBeVisible();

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
