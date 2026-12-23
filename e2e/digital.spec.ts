import { expect, test, type Page } from '@playwright/test';
import { newProject, watchConsole } from './helpers';

/**
 * Criterios de salida de la Fase 5 en un navegador real: el motor digital por eventos (en
 * un Worker) da la tabla de verdad de una compuerta, cambia con las entradas lógicas que se
 * pulsan en el esquema y hace contar a un contador de 4 bits con su reloj.
 */

const panel = (page: Page) => page.getByRole('region', { name: 'Simulación' });
const finalValue = (page: Page, ref: string) => panel(page).locator(`[data-digital-value="${ref}"]`);

async function simulateDigital(page: Page) {
  await panel(page).getByLabel('Análisis').selectOption('digital');
  await panel(page).getByRole('button', { name: 'Simular' }).click();
  await expect(panel(page).locator('output')).toContainText(/eventos · \d+ ms/, { timeout: 15_000 });
}

test('Compuerta XOR: tabla de verdad y entradas que se cambian desde el esquema', async ({ page }) => {
  const problems = watchConsole(page);
  const { click, place } = await newProject(page, 'XOR');
  await place('Entrada lógica', -14, -4); // Y (-10,-4)
  await place('Entrada lógica', -14, 2); // Y (-10,2)
  await place('Compuerta XOR', 0, -2); // A (0,-2), B (0,0), Y (6,-1)
  await place('Sonda lógica', 12, -1); // A (12,-1)
  await page.keyboard.press('Escape');

  await click(-10, -4); // IN1 → A
  await click(-5, -4);
  await click(-5, -2);
  await click(0, -2);
  await click(-10, 2); // IN2 → B
  await click(-3, 2);
  await click(-3, 0);
  await click(0, 0);
  await click(6, -1); // Y → sonda
  await click(12, -1);
  await expect(page.getByText('Sin problemas de conexión.')).toBeVisible();

  await simulateDigital(page);
  const table = panel(page).locator('[data-truth-table]');
  await expect(table).toBeVisible();
  const expected: Record<string, string> = { '00': '0', '01': '1', '10': '1', '11': '0' };
  for (const [row, out] of Object.entries(expected)) {
    await expect(table.locator(`[data-row="${row}"] [data-output="P1"]`)).toHaveText(out);
  }
  await expect(finalValue(page, 'P1')).toHaveText('0');

  // Un clic sobre la entrada lógica la pone a 1 y vuelve a simular: la sonda pasa a 1.
  await click(-12.5, -4);
  await expect(finalValue(page, 'P1')).toHaveText('1');
  await click(-12.5, 2);
  await expect(finalValue(page, 'P1')).toHaveText('0');
  await expect(panel(page).getByText('los resultados están desactualizados')).toHaveCount(0);

  await panel(page).getByRole('tab', { name: 'Cronograma' }).click();
  await expect(panel(page).getByRole('img', { name: 'Cronograma de las señales digitales' })).toBeVisible();
  expect(problems).toEqual([]);
});

test('Contador de 4 bits con reloj: cuenta los flancos de subida y lo muestra en hexadecimal', async ({ page }) => {
  const problems = watchConsole(page);
  const { click, place } = await newProject(page, 'Contador');
  await place('Reloj$', -14, 0); // Y (-9,0), 1 kHz
  await place('Contador binario', 0, 0); // CLK (0,0), Q0..Q3 (10,0..6)
  await place('Visualizador hexadecimal', 20, 0); // D0..D3 (20,0..6)
  await page.keyboard.press('Escape');

  await click(-9, 0);
  await click(0, 0);
  for (const y of [0, 2, 4, 6]) {
    await click(10, y);
    await click(20, y);
  }
  await expect(page.getByText('Sin problemas de conexión.')).toBeVisible();

  // 10 ms a 1 kHz: flancos de subida en 0,5 ms, 1,5 ms … 9,5 ms, es decir, 10 cuentas.
  await simulateDigital(page);
  await expect(finalValue(page, 'DSP1')).toHaveText('A');
  // Con memoria no hay tabla de verdad, y se explica.
  await panel(page).getByRole('tab', { name: 'Tabla de verdad' }).click();
  await expect(panel(page)).toContainText('la tabla de verdad es para circuitos combinacionales');

  // 20 ms: 20 flancos, el contador da la vuelta (20 mód 16 = 4).
  const stop = panel(page).getByLabel('Tiempo final');
  await stop.fill('20m');
  await stop.press('Enter');
  await panel(page).getByRole('button', { name: 'Simular' }).click();
  await expect(finalValue(page, 'DSP1')).toHaveText('4');
  expect(problems).toEqual([]);
});
