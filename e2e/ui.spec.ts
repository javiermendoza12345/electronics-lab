import { expect, test } from '@playwright/test';
import { newProject, watchConsole } from './helpers';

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
