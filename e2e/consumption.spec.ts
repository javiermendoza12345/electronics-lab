import { expect, test, type Page } from '@playwright/test';
import { watchConsole } from './helpers';

async function openPractice(page: Page, id: string) {
  await page.goto(`/#/practicas/${id}`);
  await page.getByRole('button', { name: 'Abrir en el simulador' }).click();
  await expect(page).toHaveURL(/#\/proyecto\//);
}

test('la pestaña Consumo dice lo que gasta la linterna y lo que durará su pila', async ({ page }) => {
  const problems = watchConsole(page);
  await openPractice(page, 'linterna-autonomia');
  await page.getByRole('button', { name: 'Simular', exact: true }).click();
  await page.getByRole('tab', { name: 'Consumo' }).click();
  await expect(page.locator('[data-consumption="watts"]')).toHaveText(/1\d\d mW/);
  await expect(page.locator('[data-battery="BT1"]')).toContainText('100 %');
  await expect(page.locator('[data-battery="BT1"]')).toContainText(/le quedan \d+ h/);
  await expect(page.locator('[data-load="R1"]')).toBeVisible();

  const hours = page.getByLabel('Horas de uso al día');
  await hours.fill('2');
  await hours.press('Enter');
  await expect(page.locator('[data-battery="BT1"]')).toContainText(/Usándolo 2 h al día: \d+ días/);
  expect(problems).toEqual([]);
});

test('sin batería, calcula lo que duraría con la que se elija', async ({ page }) => {
  await openPractice(page, 'led-con-resistencia');
  await page.getByRole('button', { name: 'Simular', exact: true }).click();
  await page.getByRole('tab', { name: 'Consumo' }).click();
  const runtime = page.locator('[data-consumption="runtime"]');
  await expect(runtime).toContainText('Duraría');
  const before = await runtime.innerText();
  await page.getByLabel('Batería', { exact: true }).selectOption('Plomo-ácido (12 V)');
  await expect(runtime).not.toHaveText(before);
});

test('en tiempo real mide el gasto de un Arduino', async ({ page }) => {
  await openPractice(page, 'blink-arduino');
  await page.getByRole('button', { name: 'Ejecutar', exact: true }).click();
  await page.getByRole('tab', { name: 'Consumo' }).click();
  await expect(page.locator('[data-supply$="La propia placa"]')).toContainText('45 mA', { timeout: 30_000 });
  await expect(page.locator('[data-supply$="Pines"]')).toBeVisible();
});
