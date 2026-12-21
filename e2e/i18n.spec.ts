import { expect, test } from '@playwright/test';
import { watchConsole } from './helpers';

test('la interfaz cambia a inglés, se recuerda y traduce el catálogo de piezas', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  await page.getByRole('button', { name: /Switch to English/ }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('button', { name: 'New project' })).toBeVisible();

  await page.reload();
  await page.getByLabel('Name of the new circuit').fill('English');
  await page.getByRole('button', { name: 'New project' }).click();
  await expect(page.getByTestId('circuit-canvas').locator('canvas').first()).toBeVisible();
  // Catálogo traducido: nombres de piezas y categorías.
  await expect(page.getByRole('button', { name: /^Resistor/ }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /Passive/ }).first()).toBeVisible();
  const bar = page.getByRole('contentinfo', { name: 'Status bar' });
  await expect(bar.getByRole('button', { name: 'Start simulation' })).toBeEnabled();

  // Y vuelta al español.
  await page.getByRole('button', { name: /Cambiar a español/ }).click();
  await expect(page.getByRole('contentinfo', { name: 'Barra de estado' })).toBeVisible();
  expect(problems).toEqual([]);
});

test('la Academia, las prácticas y la corrección están en inglés', async ({ page }) => {
  const problems = watchConsole(page);
  await page.addInitScript(() => localStorage.setItem('elab.lang', 'en'));
  await page.goto('/#/academia/ley-de-ohm');
  await expect(page.locator('#tutorial-title')).toHaveText("Ohm's law");
  await expect(page.getByText('Mixing kΩ and Ω in the calculation.')).toBeVisible();
  await page.getByRole('button', { name: 'Open in the simulator' }).click();
  await expect(page).toHaveURL(/#\/proyecto\//);
  await page.goto('/#/academia/ley-de-ohm');
  const exercise = page.locator('[data-exercise]').first();
  await exercise.getByRole('button', { name: 'Check my project' }).click();
  await expect(exercise.getByRole('list', { name: 'Grading result' })).toContainText(/reads .*; expected between/, { timeout: 30_000 });

  await page.goto('/#/practicas');
  await expect(page.getByRole('heading', { name: 'Novice' })).toBeVisible();
  await expect(page.locator('[data-practice]').first()).toContainText('LED with resistor');
  await expect(page.locator('[data-challenge]').first()).toContainText('Save the LED');
  // Ni una palabra con tilde o eñe: no queda ningún texto en español en el índice.
  expect(await page.getByRole('main').innerText()).not.toMatch(/[áéíóúñ¿¡]/i);
  expect(problems).toEqual([]);
});
