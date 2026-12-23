import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { newProject, waitSaved, watchConsole } from './helpers';

/** Informe de práctica: rellenar, medir desde el propio informe y descargar el PDF. */

async function openReport(page: Page) {
  await page.getByRole('button', { name: 'Guardar imagen' }).click();
  await page.getByRole('menuitem', { name: 'Informe de práctica (PDF)' }).click();
  const dialog = page.getByRole('dialog', { name: 'Informe de práctica' });
  await expect(dialog.locator('[data-report-page]').first()).toBeVisible();
  return dialog;
}

async function importProject(page: Page, file: string, name: string) {
  await page.goto('/');
  await page.getByTestId('import-input').setInputFiles(fileURLToPath(new URL(`./fixtures/${file}.elab.json`, import.meta.url)));
  await page.getByRole('link', { name: new RegExp(name) }).click();
  await expect(page.getByTestId('circuit-canvas').locator('canvas').first()).toBeVisible();
}

test('mide el circuito, recuerda los textos y descarga el PDF', async ({ page }) => {
  const problems = watchConsole(page);
  await importProject(page, 'monte-carlo-filtro-rc', 'Monte Carlo de un filtro RC');
  let dialog = await openReport(page);
  const preview = dialog.getByRole('region', { name: 'Vista previa del informe' });
  await expect(preview).toContainText('Sin mediciones');
  await dialog.getByRole('button', { name: 'Medir el circuito' }).click();
  await expect(preview).toContainText('Lectura del diagrama de Bode', { timeout: 60_000 });
  await expect(preview).toContainText('Monte Carlo con 100 circuitos', { timeout: 60_000 });
  await expect(preview).toContainText('Magnitud (dB)');

  await dialog.getByLabel('Autor').fill('Ana Núñez');
  await dialog.getByLabel('Conclusiones').fill('El corte medido coincide con 1/(2πRC).');
  await expect(preview).toContainText('El corte medido coincide con 1/(2πRC).');
  const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Descargar PDF' }).click()]);
  expect(download.suggestedFilename()).toMatch(/-informe\.pdf$/);
  const pdf = (await readFile(await download.path())).toString('latin1');
  expect(pdf.startsWith('%PDF-1.4')).toBe(true);
  expect(pdf.match(/\/Type \/Page /g)?.length).toBe(await dialog.locator('[data-report-page]').count());

  await dialog.getByRole('button', { name: 'Cerrar ventana' }).click();
  await waitSaved(page);
  await page.reload();
  dialog = await openReport(page);
  await expect(dialog.getByLabel('Conclusiones')).toHaveValue('El corte medido coincide con 1/(2πRC).');
  await expect(dialog.getByLabel('Autor')).toHaveValue('Ana Núñez');
  expect(problems).toEqual([]);
});

test('en una ventana baja se llega a todo sin que nada se salga', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 640 });
  await newProject(page, 'Informe vacío');
  const dialog = await openReport(page);
  await expect(dialog.getByRole('button', { name: 'Descargar PDF' })).toBeInViewport();
  await dialog.getByLabel('Conclusiones').scrollIntoViewIfNeeded();
  await expect(dialog.getByLabel('Conclusiones')).toBeInViewport();
  const overflow = await dialog.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
