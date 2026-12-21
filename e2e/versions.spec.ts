import { expect, test } from '@playwright/test';
import { newProject, waitSaved, watchConsole } from './helpers';

test('guardar una versión, compararla con la actual y volver a ella', async ({ page }) => {
  const problems = watchConsole(page);
  const { place } = await newProject(page, 'Con historia');
  await place('Resistencia', -6, 0);
  await page.keyboard.press('Escape');
  await waitSaved(page);

  const openVersions = async () => {
    await page.getByRole('button', { name: 'Historial de cambios' }).click();
    await page.getByRole('button', { name: 'Versiones del proyecto…' }).click();
  };
  const dialog = page.getByRole('dialog', { name: 'Versiones del proyecto' });
  await openVersions();
  await dialog.getByLabel('Nombre de la versión').fill('Solo la resistencia');
  await dialog.getByRole('button', { name: 'Guardar versión' }).click();
  await expect(dialog.getByRole('button', { name: /Solo la resistencia/ })).toBeVisible();
  await expect(dialog.getByText('No hay diferencias')).toBeVisible();
  await page.keyboard.press('Escape');

  await place('Condensador', 6, 0);
  await page.keyboard.press('Escape');
  await openVersions();
  const changes = dialog.getByRole('list', { name: 'Lista de cambios' });
  await expect(changes).toContainText('Añadido');
  await expect(changes).toContainText('C1');
  await expect(dialog.getByRole('img', { name: 'Diferencias entre las dos versiones' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Lado a lado' }).click();
  await expect(dialog.getByRole('img', { name: 'Versión actual' })).toBeVisible();

  await dialog.getByRole('button', { name: 'Restaurar esta versión' }).click();
  await expect(dialog.getByRole('button', { name: /Antes de restaurar/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByText('1 componentes ·')).toBeVisible();
  // Restaurar también se puede deshacer.
  await page.getByRole('button', { name: 'Deshacer (Ctrl+Z)' }).click();
  await expect(page.getByText('2 componentes ·')).toBeVisible();
  expect(problems).toEqual([]);
});
