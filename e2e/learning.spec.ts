import { expect, test } from '@playwright/test';
import { watchConsole } from './helpers';

/** Calculadoras, retos con evaluación, insignias y el modo profesor de punta a punta. */

test('las calculadoras responden al momento', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/#/calculadoras');
  await expect(page.getByRole('heading', { name: 'Calculadoras', level: 1 })).toBeVisible();
  await expect(page.getByRole('definition').filter({ hasText: '4.7 kΩ' }).first()).toBeVisible();
  await page.getByLabel('Banda 3: Multiplicador').selectOption('naranja');
  await expect(page.getByLabel('Valor de la resistencia')).toContainText('47 kΩ');
  await page.getByLabel('Valor', { exact: true }).fill('220');
  await expect(page.getByLabel('Colores del valor')).toHaveText('Rojo · Rojo · Marrón · Oro');
  await expect(page.getByLabel('Resultado del filtro')).toContainText('1.592 kHz');
  expect(problems).toEqual([]);
});

test('un reto se supera y da insignias', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/#/practicas');
  await expect(page.locator('[data-badge="primer-reto"]')).toHaveAttribute('data-earned', 'false');
  await page.locator('[data-challenge="equilibra-el-puente"]').click();
  await page.getByRole('button', { name: 'Comprobar mi solución' }).click();
  await expect(page.getByText('Todavía no has empezado el reto')).toBeVisible();
  await page.getByRole('button', { name: 'Empezar el reto' }).click();
  await expect(page).toHaveURL(/#\/proyecto\//);
  await page.goto('/#/retos/equilibra-el-puente');
  await page.getByRole('button', { name: 'Comprobar mi solución' }).click();
  await expect(page.getByText('Cumple 0 de 1 comprobaciones.')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('challenge-passed')).toHaveCount(0);
  await page.goto('/#/practicas/led-con-resistencia');
  await page.getByRole('button', { name: 'Abrir en el simulador' }).click();
  await expect(page).toHaveURL(/#\/proyecto\//);
  await page.goto('/#/practicas/led-con-resistencia');
  await page.getByRole('button', { name: 'Comprobar mi copia' }).click();
  await expect(page.getByTestId('practice-completed')).toBeVisible({ timeout: 30_000 });
  await page.goto('/#/practicas');
  await expect(page.locator('[data-badge="primer-circuito"]')).toHaveAttribute('data-earned', 'true');
  await expect(page.getByRole('progressbar', { name: 'Progreso del nivel novato' })).toHaveAttribute('aria-valuenow', '1');
  expect(problems).toEqual([]);
});

test('modo profesor: tarea por enlace, entrega y nota', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/#/profesor');
  await page.getByLabel('Proyecto', { exact: true }).selectOption('challenge:divisor-3v3');
  await expect(page.getByLabel('Título de la tarea')).toHaveValue('De 5 V a 3,3 V');
  await page.getByRole('button', { name: 'Crear enlace de la tarea' }).click();
  const link = await page.getByLabel('Enlace de la tarea').inputValue();
  expect(link).toMatch(/#\/tarea\/[A-Za-z0-9_-]+$/);

  await page.goto(link);
  await expect(page.locator('#task-title')).toHaveText('De 5 V a 3,3 V');
  await page.getByRole('button', { name: 'Abrir en el simulador' }).click();
  await expect(page).toHaveURL(/#\/proyecto\//);
  await page.goto(link);
  await page.getByLabel('Tu nombre').fill('Ana');
  await page.getByRole('button', { name: 'Crear enlace de entrega' }).click();
  const delivery = await page.getByLabel('Enlace de entrega').inputValue();
  expect(delivery).toMatch(/#\/entrega\/[A-Za-z0-9_-]+$/);

  await page.goto(delivery);
  await expect(page.getByText('Entrega de Ana')).toBeVisible();
  await expect(page.getByTestId('submission-score')).toContainText('0 / 1', { timeout: 30_000 });
  expect(problems).toEqual([]);
});
