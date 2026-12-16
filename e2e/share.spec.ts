import { expect, test } from '@playwright/test';
import { netlistText, newProject, waitSaved, watchConsole } from './helpers';

test('un circuito compartido por enlace se abre como copia con las mismas piezas', async ({ page, context }) => {
  const problems = watchConsole(page);
  const { place } = await newProject(page, 'Compartido');
  await place('Resistencia', -4, 0);
  await place('LED', 6, 0);
  await waitSaved(page);
  const original = page.url();
  const before = await netlistText(page);

  await page.getByRole('button', { name: 'Compartir enlace' }).click();
  const link = await page.getByLabel('Enlace del circuito').inputValue();
  expect(link).toMatch(/#\/compartir\/[A-Za-z0-9_-]+$/);

  const other = await context.newPage();
  await other.goto(link);
  await other.waitForURL(/#\/proyecto\//);
  expect(other.url()).not.toBe(original);
  await expect(other.getByRole('textbox', { name: 'Nombre del proyecto' })).toHaveValue('Compartido');
  expect(await netlistText(other)).toBe(before);

  // Un enlace dañado no abre nada a medias.
  await other.goto(link.slice(0, -10));
  await expect(other.getByRole('alert')).toContainText('El enlace');
  expect(problems).toEqual([]);
});
