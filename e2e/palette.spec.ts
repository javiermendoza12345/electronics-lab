import { expect, test } from '@playwright/test';
import { newProject, watchConsole } from './helpers';

test('Ctrl+K busca una pieza por su valor, la selecciona y ejecuta comandos', async ({ page }) => {
  const problems = watchConsole(page);
  const { place } = await newProject(page, 'Paleta');
  await place('Resistencia', -4, 0);
  await place('Resistencia', 6, 0);
  // Cambia el valor de R2 a 4k7 desde Propiedades.
  const value = page.getByLabel('Resistencia', { exact: true });
  await value.fill('4k7');
  await value.press('Enter');

  await page.keyboard.press('Control+k');
  const dialog = page.getByRole('dialog', { name: 'Paleta de comandos' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('combobox').fill('4.7k');
  await expect(dialog.getByRole('option').first()).toContainText('R2');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByLabel('Referencia')).toHaveValue('R2');

  // Un comando: cambiar a la vista de esquema.
  await page.getByRole('button', { name: 'Buscar en el circuito y comandos (Ctrl+K)' }).click();
  await dialog.getByRole('combobox').fill('vista de esquema');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Vista de esquema' })).toHaveAttribute('aria-pressed', 'true');

  // Esc cierra sin hacer nada.
  await page.keyboard.press('Control+k');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect(problems).toEqual([]);
});
