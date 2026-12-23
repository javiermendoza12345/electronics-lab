import { expect, test } from '@playwright/test';
import { createExam, newProject, waitSaved, watchConsole } from './helpers';

const TITLE = 'Crear un circuito desde una tabla de verdad';

test('de la tabla de verdad al circuito: mapa, ecuación, compuertas y simulación', async ({ page }) => {
  const problems = watchConsole(page);
  await newProject(page, 'Karnaugh');
  await page.getByRole('button', { name: TITLE }).click();
  const dialog = page.getByRole('dialog', { name: TITLE });
  const add = dialog.getByRole('button', { name: 'Añadir al circuito' });
  await expect(add).toBeDisabled();

  // Primos del 0 al 7, unos desde la tabla y otros desde el mapa.
  await dialog.getByRole('button', { name: 'Y con 010: 0' }).click();
  await dialog.getByRole('button', { name: 'Y con 011: 0' }).click();
  await dialog.getByRole('button', { name: 'Celda 5: 0' }).click();
  await dialog.getByRole('button', { name: 'Celda 7: 0' }).click();
  await expect(dialog.locator('[data-equation="Y"]')).toContainText('A′·B + A·C');
  await expect(dialog.getByRole('list', { name: 'Grupos del mapa' }).getByRole('listitem')).toHaveCount(2);

  // Las teclas no llegan al editor de debajo, y un nombre repetido no deja añadir.
  await dialog.getByLabel('Nombre de la salida 1').fill('A');
  await expect(dialog.getByRole('alert')).toContainText('El nombre A está repetido.');
  await expect(add).toBeDisabled();
  await dialog.getByLabel('Nombre de la salida 1').fill('PRIMO');

  await dialog.getByRole('combobox', { name: 'Compuertas' }).selectOption('nand');
  await expect(dialog.getByRole('img', { name: 'Vista previa del circuito' })).toBeVisible();
  await add.click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Sin problemas de conexión.')).toBeVisible();

  const panel = page.getByRole('region', { name: 'Simulación' });
  await expect(panel.getByLabel('Análisis')).toHaveValue('digital');
  await panel.getByRole('button', { name: 'Simular' }).click();
  const table = panel.locator('[data-truth-table]');
  await expect(table).toBeVisible();
  await expect(table.locator('[data-output="PRIMO"]')).toHaveText(['0', '0', '1', '1', '0', '1', '0', '1']);
  await waitSaved(page);

  await page.getByRole('button', { name: 'Deshacer (Ctrl+Z)' }).click();
  await expect(page.getByText('0 comp. · 0 cables')).toBeVisible();
  expect(problems).toEqual([]);
});

test('durante un examen sin ayudas la tabla de verdad está desactivada', async ({ page }) => {
  await page.goto(await createExam(page, '30'));
  await page.getByLabel('Tu nombre').fill('Ana');
  await page.getByRole('button', { name: 'Empezar el examen' }).click();
  await expect(page.getByTestId('exam-countdown')).toBeVisible();
  await newProject(page, 'Otro');
  await expect(page.getByRole('button', { name: 'La tabla de verdad está desactivada durante el examen' })).toBeDisabled();
});
