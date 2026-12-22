import { expect, test } from '@playwright/test';
import { watchConsole } from './helpers';

/** Cada proyecto de práctica se abre en el simulador desde su ficha. */
test('cada proyecto de práctica abre su circuito o programa en el simulador', async ({ page }) => {
  test.setTimeout(420_000);
  const problems = watchConsole(page);
  await page.goto('/#/practicas');
  const links = page.locator('[data-practice]');
  await expect(links.first()).toBeVisible();
  const ids = await links.evaluateAll((els) => els.map((e) => e.getAttribute('data-practice') ?? ''));
  expect(ids.length).toBeGreaterThanOrEqual(50);
  for (const id of ids) {
    await page.goto(`/#/practicas/${id}`);
    await expect(page.locator('#practice-title')).toBeVisible();
    await page.getByRole('button', { name: 'Abrir en el simulador' }).click();
    await expect(page).toHaveURL(/#\/proyecto\//);
    const plc = page.getByRole('tab', { name: 'Ladder (LD)' });
    // Los proyectos anteriores siguen abiertos en pestañas ocultas: solo cuenta el visible.
    const circuit = page.getByText(/^[1-9]\d* componentes · [1-9]\d* cables/).filter({ visible: true });
    await expect(plc.or(circuit), `la práctica ${id} no abrió su proyecto`).toBeVisible({ timeout: 15_000 });
  }
  expect(problems).toEqual([]);
});

test('el filtro por tipo y la comprobación de la copia funcionan', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/#/practicas');
  await page.getByRole('button', { name: 'PLC', exact: true }).click();
  await expect(page.locator('[data-practice="arranque-paro-plc"]')).toBeVisible();
  await expect(page.locator('[data-practice="led-con-resistencia"]')).toHaveCount(0);

  await page.goto('/#/practicas/led-con-resistencia');
  await page.getByRole('button', { name: 'Comprobar mi copia' }).click();
  await expect(page.getByText('Todavía no tienes una copia')).toBeVisible();
  await page.getByRole('button', { name: 'Abrir en el simulador' }).click();
  await expect(page).toHaveURL(/#\/proyecto\//);
  await page.goto('/#/practicas/led-con-resistencia');
  await page.getByRole('button', { name: 'Comprobar mi copia' }).click();
  const result = page.getByRole('list', { name: 'Resultado de la comprobación' });
  await expect(result).toBeVisible({ timeout: 30_000 });
  await expect(result.locator('.text-red-800')).toHaveCount(0);
  expect(problems).toEqual([]);
});

/** Con ngspice esta simulación no terminaba nunca: se detenía al minuto por límite de tiempo. */
test('el rectificador de onda completa termina de simular con ngspice', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/#/practicas/rectificador-onda-completa');
  await page.getByRole('button', { name: 'Abrir en el simulador' }).click();
  await expect(page).toHaveURL(/#\/proyecto\//);
  await page.getByRole('button', { name: 'Simular', exact: true }).click();
  await expect(page.getByRole('img', { name: 'Gráfica de tensión' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Netlist SPICE enviada a ngspice')).toBeVisible();
  expect(problems).toEqual([]);
});
