import { expect, test } from '@playwright/test';
import { watchConsole } from './helpers';

test('la interfaz cambia a inglés, se recuerda y traduce el catálogo de piezas', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  await page.getByRole('button', { name: /Switch to English/ }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('button', { name: 'New project' })).toBeVisible();

  await page.reload();
  await page.getByLabel('Name of the new circuit').fill('English');
  await page.getByRole('button', { name: 'New project' }).click();
  await expect(page.getByTestId('circuit-canvas').locator('canvas').first()).toBeVisible();
  // Catálogo traducido: nombres de piezas y categorías.
  await expect(page.getByRole('button', { name: /^Resistor/ }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /Passive/ }).first()).toBeVisible();
  const bar = page.getByRole('contentinfo', { name: 'Status bar' });
  await expect(bar.getByRole('button', { name: 'Start simulation' })).toBeEnabled();

  // Y vuelta al español.
  await page.getByRole('button', { name: /Cambiar a español/ }).click();
  await expect(page.getByRole('contentinfo', { name: 'Barra de estado' })).toBeVisible();
  expect(problems).toEqual([]);
});
