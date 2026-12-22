import { expect, test, type Page } from '@playwright/test';
import { newProject, waitSaved, watchConsole } from './helpers';

const tabs = (page: Page) => page.getByRole('tablist', { name: 'Pestañas de proyectos' });
const tab = (page: Page, name: string) => tabs(page).getByRole('tab', { name });
const counts = (page: Page) => page.getByRole('contentinfo', { name: 'Barra de estado' }).getByText(/comp\. ·/);

/** Varios circuitos abiertos a la vez, cada uno con su historial, y la lista tras recargar. */
test('trabajar con varios proyectos en pestañas', async ({ page }) => {
  const problems = watchConsole(page);
  const a = await newProject(page, 'Primero');
  await a.place('Resistencia', -4, 0);
  await page.keyboard.press('Escape');
  await expect(counts(page)).toContainText('1 comp.');

  // Otro proyecto en una pestaña nueva, sin salir del editor.
  await page.getByRole('button', { name: 'Abrir otro proyecto' }).click();
  await page.getByRole('menuitem', { name: 'Circuito nuevo' }).click();
  await expect(tab(page, 'Nuevo circuito')).toHaveAttribute('aria-selected', 'true');
  const rename = page.getByRole('textbox', { name: 'Nombre del proyecto' });
  await rename.fill('Segundo');
  await rename.press('Enter');
  await page.waitForTimeout(200); // encuadre inicial
  await a.place('Condensador', 4, 0);
  await a.place('Condensador', 4, 6);
  await page.keyboard.press('Escape');
  await expect(counts(page)).toContainText('2 comp.');
  await expect(tab(page, 'Primero')).toHaveAttribute('aria-selected', 'false');
  await expect(tab(page, 'Segundo')).toHaveAttribute('aria-selected', 'true');

  // Volver a la primera: conserva su circuito y su historial de deshacer.
  await tab(page, 'Primero').click();
  await expect(tab(page, 'Primero')).toHaveAttribute('aria-selected', 'true');
  await expect(counts(page)).toContainText('1 comp.');
  await page.getByRole('button', { name: 'Deshacer (Ctrl+Z)' }).click();
  await expect(counts(page)).toContainText('0 comp.');
  // Los atajos solo actúan en la pestaña visible.
  await tab(page, 'Segundo').click();
  await expect(counts(page)).toContainText('2 comp.');
  await page.getByTestId('circuit-canvas').click({ position: { x: 40, y: 40 } });
  await page.keyboard.press('Control+z');
  await expect(counts(page)).toContainText('1 comp.');
  // Los dos guardados antes de recargar: el estado que se ve es solo el de la pestaña activa.
  await waitSaved(page);
  await tab(page, 'Primero').click();
  await expect(counts(page)).toContainText('0 comp.');
  await waitSaved(page);

  // Las pestañas sobreviven a una recarga.
  await page.reload();
  await expect(tab(page, 'Primero')).toHaveAttribute('aria-selected', 'true');
  await expect(tab(page, 'Segundo')).toBeVisible();
  await tab(page, 'Segundo').click();
  await expect(counts(page)).toContainText('1 comp.');

  // El panel de proyectos y la Academia no cierran las pestañas.
  await page.getByRole('link', { name: 'Mis proyectos' }).click();
  await page.getByRole('link', { name: /Pestañas/ }).click();
  await expect(tab(page, 'Segundo')).toHaveAttribute('aria-selected', 'true');

  // Abrir uno guardado desde «+» y cerrar la activa: queda la vecina.
  await page.getByRole('button', { name: 'Abrir otro proyecto' }).click();
  await page.getByRole('menuitem', { name: 'Circuito nuevo' }).click();
  await expect(tab(page, 'Nuevo circuito')).toHaveAttribute('aria-selected', 'true');
  await tabs(page).getByRole('button', { name: 'Cerrar pestaña' }).last().click();
  await expect(tab(page, 'Nuevo circuito')).toHaveCount(0);
  await expect(tab(page, 'Segundo')).toHaveAttribute('aria-selected', 'true');

  // Renombrar actualiza el nombre de la pestaña.
  const name = page.getByRole('textbox', { name: 'Nombre del proyecto' });
  await name.fill('Segundo renombrado');
  await name.press('Enter');
  await expect(tab(page, 'Segundo renombrado')).toBeVisible();
  expect(problems).toEqual([]);
});

/** El mismo proyecto abierto en dos pestañas del navegador: ninguna pisa a la otra. */
test('avisa si el proyecto cambió en otra pestaña del navegador', async ({ page, context }) => {
  const problems = watchConsole(page);
  const a = await newProject(page, 'Compartido entre pestañas');
  await waitSaved(page);
  const other = await context.newPage();
  await other.goto(page.url());
  await expect(other.getByTestId('circuit-canvas')).toBeVisible();

  // Se edita en la primera pestaña…
  await a.place('Resistencia', -4, 0);
  await page.keyboard.press('Escape');
  await waitSaved(page);

  // …y la segunda, que tenía la versión anterior, lo sabe y no guarda encima.
  const banner = other.getByRole('alert').filter({ hasText: 'otra pestaña o ventana' });
  await expect(banner).toBeVisible();
  await expect(counts(other)).toContainText('0 comp.');
  await banner.getByRole('button', { name: 'Usar la otra versión' }).click();
  await expect(counts(other)).toContainText('1 comp.');
  await expect(banner).toHaveCount(0);

  // Un cambio de nombre en otra pestaña se adopta sin preguntar.
  const name = page.getByRole('textbox', { name: 'Nombre del proyecto' });
  await name.fill('Nombre nuevo');
  await name.press('Enter');
  await waitSaved(page);
  await expect(other.getByRole('textbox', { name: 'Nombre del proyecto' })).toHaveValue('Nombre nuevo');
  await expect(tab(other, 'Nombre nuevo')).toBeVisible();
  await expect(other.getByRole('alert').filter({ hasText: 'otra pestaña o ventana' })).toHaveCount(0);
  expect(problems).toEqual([]);
});
