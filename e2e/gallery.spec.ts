import { expect, test } from '@playwright/test';
import { newProject, waitSaved, watchConsole } from './helpers';

test('buscar en la galería y abrir una copia', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/#/galeria');
  const list = page.getByRole('list', { name: 'Circuitos de la galería' });
  await expect(list.getByRole('listitem').first()).toBeVisible();
  await page.getByLabel('Buscar en la galería').fill('bode');
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await list.getByRole('button', { name: 'Abrir una copia' }).click();
  await expect(page.getByRole('textbox', { name: 'Nombre del proyecto' })).toHaveValue(/Bode/);
  expect(problems).toEqual([]);
});

test('compartir una colección por enlace', async ({ page, browser }) => {
  const { place } = await newProject(page, 'Para compartir');
  await place('Resistencia', -6, 0);
  await page.keyboard.press('Escape');
  await waitSaved(page);
  await page.getByRole('button', { name: 'Compartir enlace' }).click();
  await page.getByRole('button', { name: /Publicar en la galería/ }).click();
  await expect(page.getByLabel('Título')).toHaveValue('Para compartir');
  await page.getByLabel('Título').fill('Mis primeros circuitos');
  await page.getByRole('button', { name: 'Crear enlace de la colección' }).click();
  const link = await page.getByLabel('Enlace de la colección').inputValue();

  const other = await (await browser.newContext()).newPage();
  const problems = watchConsole(other);
  await other.goto(link);
  await expect(other.getByRole('heading', { name: 'Mis primeros circuitos' })).toBeVisible();
  await other.getByRole('button', { name: 'Abrir una copia' }).click();
  await expect(other.getByText('1 componentes ·')).toBeVisible();
  expect(problems).toEqual([]);
});
