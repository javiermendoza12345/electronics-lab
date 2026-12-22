import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { newProject, waitSaved, watchConsole } from './helpers';

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Copia de seguridad' });
const openDialog = async (page: Page) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Copia de seguridad' }).click();
};

/** Borra los datos del navegador como lo haría la persona, y vuelve a abrir la aplicación. */
async function wipe(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Storage.clearDataForOrigin', { origin: new URL(page.url()).origin, storageTypes: 'indexeddb,local_storage' });
  await page.goto('about:blank');
  await page.goto('/');
  await expect(page.getByText('Todavía no hay proyectos.')).toBeVisible();
}

test('guardar todo en un archivo, perder los datos y recuperarlos', async ({ page }) => {
  const problems = watchConsole(page);
  const { place } = await newProject(page, 'Para recuperar');
  await place('Resistencia', -6, 0);
  await place('Condensador', 6, 0);
  await page.keyboard.press('Escape');
  await waitSaved(page);
  await newProject(page, 'Otro');
  await page.goto('/');
  await expect(page.getByText('Aún no tienes ninguna copia')).toBeVisible();

  await openDialog(page);
  const download = page.waitForEvent('download');
  await dialog(page).getByRole('button', { name: 'Guardar copia en un archivo' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^electronics-lab-\d{4}-\d\d-\d\d-\d{6}-[a-z0-9]{6}\.elab\.gz$/);
  await expect(dialog(page).getByText(/Copia guardada en .*Proyectos: 2\./)).toBeVisible();
  const buffer = await readFile(await file.path());

  await wipe(page);
  await openDialog(page);
  await dialog(page).getByTestId('backup-input').setInputFiles({ name: 'copia.elab.gz', mimeType: 'application/gzip', buffer });
  const list = dialog(page).getByRole('list', { name: 'Proyectos de la copia' });
  await expect(list.getByRole('listitem')).toHaveCount(2);
  await expect(list.getByText('No está en este equipo')).toHaveCount(2);
  await list.getByRole('checkbox', { name: /Otro/ }).uncheck();
  await dialog(page).getByRole('button', { name: 'Restaurar lo seleccionado' }).click();
  await expect(dialog(page).getByText('Proyectos restaurados: 1.')).toBeVisible();
  await page.keyboard.press('Escape');
  const mine = page.getByRole('region', { name: 'Mis proyectos' });
  await expect(mine.getByText('Otro')).toHaveCount(0);
  await mine.getByRole('link', { name: /Para recuperar/ }).click();
  await expect(page.getByText('2 componentes ·')).toBeVisible();
  expect(problems).toEqual([]);
});

test('un archivo que no es una copia se rechaza con un mensaje', async ({ page }) => {
  await openDialog(page);
  await dialog(page).getByTestId('backup-input').setInputFiles({ name: 'foto.gz', mimeType: 'application/gzip', buffer: Buffer.from('no soy una copia') });
  await expect(dialog(page).getByRole('alert')).toContainText('no es una copia de seguridad');
});

test('la copia automática en una carpeta sobrevive a borrar los datos', async ({ page }) => {
  const problems = watchConsole(page);
  // El selector del sistema no se puede manejar desde la prueba: la carpeta es una del navegador.
  await page.addInitScript(() => {
    Object.assign(window, { showDirectoryPicker: async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Copias', { create: true }) });
  });
  await newProject(page, 'En carpeta');
  await openDialog(page);
  const copies = dialog(page).getByLabel('Copias de la carpeta');
  await expect(copies).toHaveCount(0);
  await dialog(page).getByRole('button', { name: 'Elegir carpeta…' }).click();
  await expect(copies.locator('option')).toHaveCount(1);

  // La carpeta se recuerda al recargar.
  await page.reload();
  await expect(page.getByText(/Última copia:/)).toBeVisible();

  await wipe(page);
  await openDialog(page);
  await dialog(page).getByRole('button', { name: 'Elegir carpeta…' }).click();
  await expect(copies.locator('option')).toHaveCount(1);
  await dialog(page).getByRole('button', { name: 'Abrir copia' }).click();
  await dialog(page).getByRole('button', { name: 'Restaurar lo seleccionado' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('link', { name: /En carpeta/ })).toBeVisible();
  expect(problems).toEqual([]);
});
