import { expect, test } from '@playwright/test';
import { watchConsole } from './helpers';

test('guía de montaje en protoboard: pasos, teclado, avance guardado y tamaño de placa', async ({ page }) => {
  const problems = watchConsole(page);
  // Ventana baja, como un portátil con la pantalla ampliada.
  await page.setViewportSize({ width: 1280, height: 660 });
  await page.goto('/#/practicas/multivibrador-astable');
  await page.getByRole('button', { name: 'Abrir en el simulador' }).click();
  await expect(page).toHaveURL(/#\/proyecto\//);
  const guide = page.getByRole('dialog', { name: 'Montaje en protoboard' });
  const open = async () => {
    await page.getByRole('button', { name: 'Guardar imagen' }).click();
    await page.getByRole('menuitem', { name: /Montar en protoboard/ }).click();
    await expect(guide).toBeVisible();
  };
  await open();
  const step = guide.getByRole('region', { name: 'Paso actual' });
  const next = guide.getByRole('button', { name: 'Hecho, siguiente' });
  await expect(step).toContainText('Paso 1 de');
  await expect(next).toBeInViewport();
  await expect(guide.locator('[data-wire]')).toHaveCount(1);

  await next.click();
  await page.keyboard.press('ArrowRight');
  await expect(step).toContainText('Paso 3 de');
  await expect(guide.locator('[data-wire]')).toHaveCount(3);
  // Los agujeros del paso están marcados en el dibujo.
  await expect(guide.locator('[data-spot]')).toHaveCount(2);

  // Al cerrar y volver a abrir se sigue donde se dejó.
  await page.keyboard.press('Escape');
  await expect(guide).toBeHidden();
  await open();
  await expect(step).toContainText('Paso 3 de');

  await guide.getByRole('button', { name: /^\d+ ?D1 · LED/ }).click();
  await expect(step).toContainText(/La patilla larga \(\+\) en [a-j]\d+ y la corta/);
  await expect(guide.locator('[data-part="D1"]')).toHaveCount(1);
  await guide.getByRole('button', { name: 'Ver terminado' }).click();
  await expect(guide.locator('[data-part]')).toHaveCount(10);

  await guide.getByLabel('Protoboard', { exact: true }).selectOption('830');
  await expect(guide.getByText(/^1 de 830 puntos · 10 piezas/)).toBeVisible();
  expect(problems).toEqual([]);
});

test('un proyecto vacío explica que no hay nada que montar', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Nombre del nuevo circuito').fill('Vacío');
  await page.getByRole('button', { name: 'Nuevo proyecto' }).click();
  await page.getByRole('button', { name: 'Guardar imagen' }).click();
  await page.getByRole('menuitem', { name: /Montar en protoboard/ }).click();
  await expect(page.getByRole('dialog', { name: 'Montaje en protoboard' }).getByRole('alert')).toContainText('No hay nada que montar');
});
