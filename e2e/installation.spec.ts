import { expect, test, type Page } from '@playwright/test';
import { watchConsole } from './helpers';

async function runPractice(page: Page, id: string) {
  await page.goto(`/#/practicas/${id}`);
  await page.getByRole('button', { name: 'Abrir en el simulador' }).click();
  await expect(page).toHaveURL(/#\/proyecto\//);
  await page.getByRole('button', { name: 'Ejecutar', exact: true }).click();
}

test('una falla en los contactos dispara su termomagnético y se puede rearmar', async ({ page }) => {
  const problems = watchConsole(page);
  await runPractice(page, 'casa-pequena');
  await page.getByLabel('SA1 encendido').click();
  await page.getByLabel('TC2 enchufado').click();
  await expect(page.getByText('disparado por cortocircuito')).toBeVisible({ timeout: 15_000 });
  const breaker = page.getByLabel('QF3 cerrado');
  await expect(breaker).not.toBeChecked();
  await expect(page.getByLabel('QF1 cerrado')).toBeChecked();

  await page.getByLabel('TC2 enchufado').click();
  await breaker.click();
  await expect(page.getByText('disparado por cortocircuito')).toHaveCount(0);
  await expect(breaker).toBeChecked();
  expect(problems).toEqual([]);
});

test('el contactor se enclava al soltar el botón de arranque y el de paro lo suelta', async ({ page }) => {
  const problems = watchConsole(page);
  await runPractice(page, 'arranque-motor-trifasico');
  const hold = async (name: RegExp) => {
    await page.getByRole('button', { name }).hover();
    await page.mouse.down();
    await page.waitForTimeout(400);
    await page.mouse.up();
  };
  await hold(/arranque SB2/);
  await page.getByRole('tab', { name: 'Lecturas' }).click();
  await expect(page.getByText('1740 rpm').first()).toBeVisible({ timeout: 20_000 });
  await page.getByRole('tab', { name: 'Mandos' }).click();
  await hold(/paro SB1/);
  await page.getByRole('tab', { name: 'Lecturas' }).click();
  await expect(page.getByText('parado').first()).toBeVisible({ timeout: 30_000 });
  expect(problems).toEqual([]);
});

test('la calculadora elige protección y calibre', async ({ page }) => {
  await page.goto('/#/calculadoras');
  const result = page.getByLabel('Circuito recomendado');
  await expect(result).toContainText('14 AWG');
  await page.getByLabel('Distancia al tablero').fill('40');
  await expect(result).toContainText('10 AWG');
});
