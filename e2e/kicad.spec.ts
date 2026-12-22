import { expect, test } from '@playwright/test';
import { DIVIDER } from '../frontend/src/modules/editor/kicad/fixtures';
import { netlistText, watchConsole } from './helpers';

const kicad = (page: import('@playwright/test').Page) => page.getByTestId('import-kicad-input');

test('importar un esquema de KiCad, simularlo, exportarlo y volver a importarlo', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/');
  await kicad(page).setInputFiles({ name: 'divisor.kicad_sch', mimeType: 'text/plain', buffer: Buffer.from(DIVIDER) });
  await expect(page.getByText('Importado "Divisor de KiCad".')).toBeVisible();
  await expect(page.getByText(/Conn_01x02 \(J1\)/)).toBeVisible();
  await page.getByRole('link', { name: /Divisor de KiCad/ }).first().click();
  await expect(page.getByTestId('circuit-canvas').locator('canvas').first()).toBeVisible();
  const before = await netlistText(page);
  for (const text of ['SALIDA', 'BT1', 'R1', 'R2', 'J1']) expect(before).toContain(text);
  // Una pieza sin modelo no impide simular el resto: 9 V · 2k / (1k + 2k) = 6 V.
  await page.getByRole('button', { name: 'Simular', exact: true }).click();
  await expect(page.getByText(/^6([.,]0+)? V$/).first()).toBeVisible({ timeout: 30_000 });

  await page.getByRole('button', { name: 'Guardar imagen' }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: /Proyecto de KiCad/ }).click()]);
  expect(download.suggestedFilename()).toMatch(/-kicad\.zip$/);
  const zip = Buffer.concat(await (await download.createReadStream()).toArray());
  for (const name of ['.kicad_pro', '.kicad_sch', '.kicad_pcb', 'ElectronicsLab.kicad_sym', 'LEEME.txt']) expect(zip.toString('latin1')).toContain(name);

  await page.goto('/');
  await kicad(page).setInputFiles({ name: 'vuelta.zip', mimeType: 'application/zip', buffer: zip });
  await expect(page.getByText(/^Importado "/)).toBeVisible();
  await page.getByRole('link', { name: /Divisor de KiCad/ }).first().click();
  await expect(page.getByTestId('circuit-canvas').locator('canvas').first()).toBeVisible();
  expect((await netlistText(page)).replace(/\s+/g, ' ')).toBe(before.replace(/\s+/g, ' '));
  expect(problems).toEqual([]);
});

test('un archivo que no es un esquema se explica y no crea ningún proyecto', async ({ page }) => {
  await page.goto('/');
  await kicad(page).setInputFiles({ name: 'placa.kicad_pcb', mimeType: 'text/plain', buffer: Buffer.from('(kicad_pcb (version 20221018))') });
  await expect(page.getByRole('alert')).toContainText('Es una placa');
  await expect(page.getByText('Todavía no hay proyectos')).toBeVisible();
});
