import { expect, test } from '@playwright/test';
import { DIVIDER, dividerBoard } from '../frontend/src/modules/editor/kicad/fixtures';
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

test('una placa de KiCad se ve tal cual, se compara con el circuito y se devuelve entera', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/');
  await kicad(page).setInputFiles([
    { name: 'divisor.kicad_sch', mimeType: 'text/plain', buffer: Buffer.from(DIVIDER) },
    { name: 'divisor.kicad_pcb', mimeType: 'text/plain', buffer: Buffer.from(dividerBoard()) },
  ]);
  await expect(page.getByText('Importado "Divisor de KiCad".')).toBeVisible();
  await page.getByRole('link', { name: /Divisor de KiCad/ }).first().click();
  await page.getByRole('button', { name: 'Guardar imagen' }).click();
  await page.getByRole('menuitem', { name: /Diseñar la placa/ }).click();
  const studio = page.getByRole('dialog', { name: 'Diseño de placa' });
  await expect(studio.getByText('40 × 25 mm · 2 capas · 0 vías')).toBeVisible();
  await expect(studio.getByText(/Sin errores/)).toBeVisible();
  await expect(studio.getByLabel('Caras')).toHaveCount(0);

  const [download] = await Promise.all([page.waitForEvent('download'), studio.getByRole('button', { name: 'Proyecto de KiCad' }).click()]);
  const zip = Buffer.concat(await (await download.createReadStream()).toArray());
  expect(zip.toString('latin1')).toContain('Resistor_THT:R_Axial_DIN0207');

  // El trazado automático sigue a mano.
  await studio.getByRole('combobox', { name: /^Placa/ }).selectOption('auto');
  await expect(studio.getByLabel('Caras')).toBeVisible();

  // Quitarla se puede deshacer, y se queda guardada en el proyecto.
  await studio.getByRole('button', { name: 'Quitar la placa' }).click();
  await expect(studio.getByText('Placa quitada del proyecto.')).toBeVisible();
  await studio.getByRole('button', { name: 'Deshacer' }).click();
  await expect(studio.getByText(/2 capas/)).toBeVisible();

  // Una placa a la que le falta una pieza del circuito.
  const without = dividerBoard().replace(/^\(footprint "Resistor_THT:R_Axial_DIN0207"[^\n]*"R2"[^\n]*$/m, '');
  await studio.getByTestId('import-board-input').setInputFiles({ name: 'nueva.kicad_pcb', mimeType: 'text/plain', buffer: Buffer.from(without) });
  await expect(studio.getByText('R2 está en el circuito, pero no en la placa.')).toBeVisible();
  await studio.getByTestId('import-board-input').setInputFiles({ name: 'mala.kicad_pcb', mimeType: 'text/plain', buffer: Buffer.from('(otra_cosa)') });
  await expect(studio.getByRole('alert')).toContainText('No es una placa de KiCad');
  expect(problems).toEqual([]);
});

test('una placa sin esquema se convierte en un circuito', async ({ page }) => {
  await page.goto('/');
  await kicad(page).setInputFiles({ name: 'sola.kicad_pcb', mimeType: 'text/plain', buffer: Buffer.from(dividerBoard({ version: 20260206 })) });
  await expect(page.getByText('Importado "sola".')).toBeVisible();
  await expect(page.getByText(/no traía su esquema/)).toBeVisible();
  await page.getByRole('link', { name: /sola/ }).first().click();
  await expect(page.getByTestId('circuit-canvas').locator('canvas').first()).toBeVisible();
  const text = await netlistText(page);
  for (const ref of ['BT1', 'R1', 'R2', 'J1']) expect(text).toContain(ref);
});

test('una placa vacía se explica y no crea ningún proyecto', async ({ page }) => {
  await page.goto('/');
  await kicad(page).setInputFiles({ name: 'placa.kicad_pcb', mimeType: 'text/plain', buffer: Buffer.from('(kicad_pcb (version 20221018))') });
  await expect(page.getByRole('alert')).toContainText('La placa está vacía');
  await expect(page.getByText('Todavía no hay proyectos')).toBeVisible();
});
