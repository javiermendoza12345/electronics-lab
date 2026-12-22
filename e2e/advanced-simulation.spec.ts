import { expect, test, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { watchConsole } from './helpers';

/** Barrido, Monte Carlo, temperatura y emisoras, desde el panel de simulación. */

const panel = (page: Page) => page.getByRole('region', { name: 'Simulación' });

/** Importa un proyecto de `fixtures` como lo haría una persona y lo abre en el editor. */
async function openProject(page: Page, file: string, name: string) {
  await page.goto('/');
  await page.getByTestId('import-input').setInputFiles(fileURLToPath(new URL(`./fixtures/${file}.elab.json`, import.meta.url)));
  await page.getByRole('link', { name: new RegExp(name) }).click();
  await expect(page.getByTestId('circuit-canvas').locator('canvas').first()).toBeVisible();
}

async function simulate(page: Page) {
  await panel(page).getByRole('button', { name: 'Simular', exact: true }).click();
  await expect(panel(page).getByRole('status')).toContainText(/ · \d+ ms/, { timeout: 60_000 });
}

test('Monte Carlo y barrido de un filtro RC', async ({ page }) => {
  const problems = watchConsole(page);
  await openProject(page, 'monte-carlo-filtro-rc', 'Monte Carlo de un filtro RC');
  await expect(panel(page).getByLabel('Simular', { exact: true })).toHaveValue('montecarlo');
  await simulate(page);
  const results = panel(page).getByRole('region', { name: 'Resultados de las variaciones' });
  await expect(results).toContainText('100 circuitos simulados');
  await results.getByLabel('Medida comparada').selectOption('highCutoff');
  // Corte nominal 1/(2π·R·C) = 1,59 kHz; con piezas del 5 % y el 10 %, se reparte alrededor.
  await expect(results.locator('[data-statistic="Sin tolerancias"]')).toHaveText(/^1\.5\d+ kHz$/);
  await expect(results.locator('[data-statistic="Mínimo"]')).toHaveText(/^1\.[34]\d* kHz$/);
  await expect(results.getByRole('list').getByRole('listitem').first()).toContainText('C1');
  await expect(results.getByRole('img', { name: /^Histograma/ })).toBeVisible();

  await panel(page).getByLabel('Simular', { exact: true }).selectOption('sweep');
  await panel(page).getByLabel('Valor que cambia').selectOption({ label: 'C1 · Capacidad' });
  const count = panel(page).getByRole('textbox', { name: 'Circuitos', exact: true });
  await count.fill('5');
  await count.press('Enter');
  await simulate(page);
  await expect(results).toContainText('5 circuitos simulados');
  await results.getByText('Tabla de valores').click();
  await expect(results.getByRole('table', { name: 'Valores del barrido' }).locator('tbody tr')).toHaveCount(5);
  expect(problems).toEqual([]);
});

// La carga es una fuente de corriente: una resistencia de 1/4 W se quemaría antes.
test('la temperatura dice qué pieza necesita disipador', async ({ page }) => {
  const problems = watchConsole(page);
  await openProject(page, 'termico-7805-tip31c', 'Disipadores para 7805 y TIP31C');
  await simulate(page);
  await panel(page).getByRole('tab', { name: /Temperatura/ }).click();
  const row = (ref: string) => panel(page).locator(`[data-thermal="${ref}"]`);
  await expect(row('U1')).toContainText('Se pasa del límite');
  await expect(row('U1')).toContainText('Necesita un disipador de');
  await expect(row('Q1')).toContainText('TIP31C');
  await expect(row('Q1')).toContainText('Lleva uno de 15 °C/W.');
  await expect(row('Q1')).toContainText('Bien');
  expect(problems).toEqual([]);
});

test('con cuatro emisoras y ruido se oye la sintonizada', async ({ page }) => {
  const problems = watchConsole(page);
  await openProject(page, 'radio-am-cuatro-emisoras', 'Radio AM con cuatro emisoras');
  await simulate(page);
  await panel(page).getByRole('tab', { name: 'Emisoras' }).click();
  const stations = panel(page).getByRole('region', { name: 'Emisoras que se oyen' });
  await expect(stations.locator('[data-station]')).toHaveCount(4);
  await expect(stations.locator('[data-tuned]')).toContainText('1.2 MHz');
  expect(problems).toEqual([]);
});

test('el calor cambia lo que hacen las piezas', async ({ page }) => {
  const problems = watchConsole(page);
  await openProject(page, 'efecto-calor', 'Efecto del calor');
  await panel(page).getByRole('checkbox', { name: 'Daños reales' }).uncheck();
  await simulate(page);
  await panel(page).getByRole('tab', { name: 'Temperatura', exact: true }).click();
  const row = (ref: string) => panel(page).locator(`[data-thermal="${ref}"]`);
  await expect(row('U1')).toContainText(/Se protege: da el \d+ % de su tensión/);
  await expect(row('U1').locator('[data-junction]')).toHaveText(/^1(49|50|51) °C$/);
  await expect(row('Q1')).toContainText('Se embala');
  await expect(row('Q1').locator('[data-junction]')).toHaveText('> 250 °C');
  await expect(panel(page)).toContainText('embalamiento térmico');

  // A 27 °C el transistor parece ir bien: es justo lo que el efecto del calor descubre.
  await panel(page).getByRole('checkbox', { name: 'Efecto del calor' }).uncheck();
  await simulate(page);
  await panel(page).getByRole('tab', { name: 'Temperatura', exact: true }).click();
  await expect(row('Q1')).toContainText('Bien');
  await expect(row('U1')).toContainText('Se pasa del límite');
  expect(problems).toEqual([]);
});
