import { expect, test, type Page } from '@playwright/test';
import { newProject, watchConsole } from './helpers';

/**
 * Criterios de salida de la Fase 3 en un navegador real: el esquema dibujado con el ratón
 * se simula con ngspice (WASM) y con el solver MNA, ambos en Workers, y los instrumentos
 * muestran las lecturas esperadas.
 */

const panel = (page: Page) => page.getByRole('region', { name: 'Simulación' });
const reading = (page: Page, label: string) => panel(page).locator(`[data-reading="${label}"]`);

async function simulate(page: Page, engineLabel: 'ngspice' | 'MNA') {
  await panel(page).getByRole('button', { name: 'Simular' }).click();
  await expect(panel(page).getByRole('status')).toContainText(new RegExp(`^${engineLabel} · \\d+ ms`), { timeout: 30_000 });
}

/** Divisor 5 V con dos resistencias de 1 kΩ y un voltímetro sobre R2, más un amperímetro en serie. */
async function drawDivider(page: Page) {
  const tools = await newProject(page, 'Divisor medido');
  const { click, place } = tools;
  await place('Fuente de tensión continua', -20, -6); // + (-20,-6), − (-20,0)
  await place('Amperímetro', -16, -10); // + (-16,-10), − (-10,-10)
  await place('Resistencia', -6, -6); // (-6,-6)–(0,-6)
  await place('Resistencia', 4, -6); // (4,-6)–(10,-6)
  await place('Tierra', -20, 8);
  await place('Voltímetro', 3, 2); // + (3,2), − (9,2)
  await page.keyboard.press('Escape');

  await click(-20, -6); // V1.+ → AM1.+
  await click(-20, -10);
  await click(-16, -10);
  await click(-10, -10); // AM1.− → R1.1
  await click(-6, -10);
  await click(-6, -6);
  await click(0, -6); // R1.2 → R2.1
  await click(4, -6);
  await click(-20, 0); // V1.− → tierra
  await click(-20, 8);
  await click(10, -6); // R2.2 → tierra
  await click(10, 8);
  await click(-20, 8);
  await click(3, 2); // VM1.+ → nodo central (sobre el cable, crea una unión)
  await click(2, 2);
  await click(2, -6);
  await click(9, 2); // VM1.− → R2.2 (sobre el cable vertical)
  await click(10, 2);
  await expect(page.getByText('Sin problemas de conexión.')).toBeVisible();
  return tools;
}

test('punto de operación de un divisor: voltímetro y amperímetro con ngspice y con MNA', async ({ page }) => {
  const problems = watchConsole(page);
  await drawDivider(page);

  await expect(panel(page).getByLabel('Análisis')).toHaveValue('op');
  await simulate(page, 'ngspice');
  await expect(reading(page, 'VM1')).toHaveText('2.5 V');
  await expect(reading(page, 'AM1')).toHaveText('2.5 mA');
  await expect(page.locator('[data-net-voltage]').filter({ hasText: '5 V' })).not.toHaveCount(0);
  await expect(panel(page).getByText('Netlist SPICE enviada a ngspice')).toBeVisible();

  await panel(page).getByLabel('Motor').selectOption('mna');
  await simulate(page, 'MNA');
  await expect(reading(page, 'VM1')).toHaveText('2.5 V');
  await expect(reading(page, 'AM1')).toHaveText('2.5 mA');

  // Al editar, los resultados se marcan como desactualizados y las lecturas desaparecen del esquema.
  await page.keyboard.press('Control+z');
  await expect(panel(page).getByText(/los resultados están desactualizados/)).toBeVisible();
  await expect(page.locator('[data-net-voltage]')).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('transitorio y respuesta en frecuencia de un filtro RC con osciloscopio', async ({ page }) => {
  const problems = watchConsole(page);
  const { click, place } = await newProject(page, 'Filtro RC simulado');
  await place('Fuente de tensión alterna', -14, -6);
  await place('Resistencia', -6, -6);
  await place('Condensador', 4, -6);
  await place('Tierra', -14, 6);
  await place('Osciloscopio', 2, -2); // CH1 (2,-2), CH2 (2,0), REF (2,2)
  await page.keyboard.press('Escape');
  await click(-14, -6);
  await click(-6, -6);
  await click(0, -6);
  await click(4, -6);
  await click(10, -6);
  await click(10, 6);
  await click(-14, 6);
  await click(-14, 0);
  await click(-14, 6);
  await click(2, -2); // CH1 → nodo R-C
  await click(2, -6);
  await click(2, 2); // REF → tierra
  await click(2, 6);

  await panel(page).getByLabel('Análisis').selectOption('tran');
  await expect(panel(page).getByLabel('Tiempo final')).toHaveValue('10 ms');
  await simulate(page, 'ngspice');
  await expect(panel(page).getByRole('img', { name: 'Gráfica de tensión' })).toBeVisible();
  await expect(panel(page).getByLabel('OSC1 CH1')).toBeChecked();

  // Osciloscopio virtual: disparado, con la frecuencia de la fuente (1 kHz) medida en CH1.
  await panel(page).getByRole('tab', { name: 'Osciloscopio', exact: true }).click();
  await expect(panel(page).getByRole('button', { name: 'Pantalla del osciloscopio' })).toBeVisible();
  await expect(panel(page).locator('[data-scope-frequency]').first()).toHaveText(/^(1(\.00?)? kHz|1000 Hz|99\d(\.\d+)? Hz)$/);
  await panel(page).getByRole('button', { name: 'Pantalla del osciloscopio' }).click({ position: { x: 60, y: 40 } });
  await panel(page).getByRole('button', { name: 'Pantalla del osciloscopio' }).click({ position: { x: 160, y: 40 }, modifiers: ['Shift'] });
  await expect(panel(page).locator('[data-cursor-dt]')).not.toBeEmpty();
  // Espectro: la fundamental es la frecuencia de la fuente.
  await panel(page).getByRole('tab', { name: 'Espectro (FFT)', exact: true }).click();
  await expect(panel(page).locator('[data-fft-summary]')).toContainText('Fundamental 1 kHz');
  await panel(page).getByRole('tab', { name: 'Gráficas', exact: true }).click();

  await panel(page).getByLabel('Motor').selectOption('mna');
  await simulate(page, 'MNA');
  await expect(panel(page).getByRole('img', { name: 'Gráfica de tensión' })).toBeVisible();

  await panel(page).getByLabel('Análisis').selectOption('ac');
  await expect(panel(page).getByLabel('Motor')).toBeDisabled();
  await simulate(page, 'ngspice');
  await expect(panel(page).getByRole('img', { name: 'Gráfica de magnitud (db)' })).toBeVisible();
  await expect(panel(page).getByRole('img', { name: 'Gráfica de fase (°)' })).toBeVisible();
  // Lectura del Bode: fc = 1/(2π·1 kΩ·C) con los valores por defecto.
  await expect(panel(page).getByRole('table', { name: 'Lectura del diagrama de Bode' })).toBeVisible();
  expect(problems).toEqual([]);
});

test('un circuito sin tierra no llega al motor y se explica por qué', async ({ page }) => {
  const problems = watchConsole(page);
  const { click, place } = await newProject(page, 'Sin tierra');
  await place('Fuente de tensión continua', -10, -6);
  await place('Resistencia', -4, -6);
  await page.keyboard.press('Escape');
  await click(-10, -6);
  await click(-4, -6);
  await click(-10, 0);
  await click(2, 0);
  await click(2, -6);

  await panel(page).getByRole('button', { name: 'Simular' }).click();
  const alert = panel(page).getByRole('alert');
  await expect(alert).toContainText('Corrige el circuito antes de simular.');
  await expect(alert).toContainText(/tierra/i);
  expect(problems).toEqual([]);
});
