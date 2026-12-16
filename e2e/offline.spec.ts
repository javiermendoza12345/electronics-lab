import { expect, test, type Page } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { newProject, watchConsole } from './helpers';

const SW_FILE = fileURLToPath(new URL('../frontend/dist/sw.js', import.meta.url));

/**
 * Criterio de salida de la Fase 8: tras la primera carga, la aplicación entera funciona sin
 * conexión. Cada módulo arranca su motor en un Worker (Academia, Arduino, PLC), así que
 * esta prueba falla si el service worker deja fuera algún Worker, WASM o dato.
 */

async function goOffline(page: Page) {
  await page.goto('/');
  await expect(page.getByText('Disponible sin conexión')).toBeVisible({ timeout: 30_000 });
  await page.context().setOffline(true);
}

test('Academia sin conexión: lección, corrección del ejercicio y proyecto del tutorial', async ({ page }) => {
  const problems = watchConsole(page);
  await goOffline(page);
  // Un enlace profundo abierto en frío, sin red: lo sirve el fallback de navegación.
  await page.goto('/#/academia/ley-de-ohm');
  await expect(page.locator('#tutorial-title')).toBeVisible();
  await page.getByRole('button', { name: 'Abrir en el simulador' }).click();
  await expect(page.getByText(/componentes ·/)).toBeVisible();
  await page.goBack();
  const exercise = page.locator('[data-exercise="diez-miliamperios"]');
  await exercise.getByRole('button', { name: 'Comprobar mi proyecto' }).click();
  await expect(exercise.locator('[data-ok="false"]')).toContainText('AM1 marca 2.55 mA', { timeout: 30_000 });
  await page.context().setOffline(false);
  expect(problems).toEqual([]);
});

test('Arduino sin conexión: el ejemplo de eco corre y responde por el monitor serie', async ({ page }) => {
  const problems = watchConsole(page);
  await goOffline(page);
  await page.reload();
  const { place } = await newProject(page, 'Eco sin red');
  await place('Arduino Uno', -14, -6);
  await page.keyboard.press('Escape');
  const panel = page.getByRole('region', { name: 'Simulación' });
  await panel.getByLabel('Análisis').selectOption('interactive');
  await panel.getByRole('tab', { name: 'Programa U1' }).click();
  await panel.getByLabel('Ejemplo').selectOption({ label: 'Eco serie' });
  await panel.getByRole('button', { name: 'Cargar', exact: true }).click();
  await panel.getByRole('button', { name: 'Ejecutar' }).click();
  await expect(panel.getByRole('status')).toContainText(/En marcha · t = \d/, { timeout: 15_000 });
  await panel.getByRole('tab', { name: 'Monitor serie U1' }).click();
  await expect(panel.getByTestId('serial-output')).toContainText('Listo');
  await panel.getByRole('button', { name: 'Detener' }).click();
  await page.context().setOffline(false);
  expect(problems).toEqual([]);
});

test('PLC sin conexión: el programa compila y el ciclo de escaneo corre', async ({ page }) => {
  const problems = watchConsole(page);
  await goOffline(page);
  await page.reload();
  await page.getByLabel('Nombre del nuevo circuito').fill('PLC sin red');
  await page.getByLabel('Tipo de proyecto').selectOption('plc');
  await page.getByRole('button', { name: 'Nuevo proyecto' }).click();
  await expect(page.getByRole('tab', { name: 'Ladder (LD)' })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('button', { name: 'RUN' }).click();
  await expect(page.getByTestId('plc-status')).toContainText('RUN · t', { timeout: 10_000 });
  await page.getByRole('button', { name: 'STOP' }).click();
  await expect(page.getByTestId('plc-status')).toHaveText('STOP');
  await page.context().setOffline(false);
  expect(problems).toEqual([]);
});

test('una versión nueva no recarga sola la página: se avisa y se actualiza al aceptar', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/');
  await expect(page.getByText('Disponible sin conexión')).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => ((window as unknown as { mark: number }).mark = 1));

  // Simula un despliegue nuevo cambiando un byte del service worker servido. Playwright no
  // intercepta la descarga del script del service worker, así que se cambia el archivo de
  // la build (con la misma longitud, porque el servidor de vista previa guarda las
  // cabeceras al arrancar) y se restaura al final.
  const original = await readFile(SW_FILE, 'utf8');
  const changed = original.replace('sourceMappingURL=sw.js.map', 'sourceMappingURL=sw.js.mbp');
  expect(changed).not.toBe(original);
  try {
    await writeFile(SW_FILE, changed);
    await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.update());
    const banner = page.getByRole('status', { name: 'Actualización disponible' });
    await expect(banner).toBeVisible({ timeout: 15_000 });
    // La página es la misma hasta que se acepta: no se ha recargado sola.
    expect(await page.evaluate(() => (window as unknown as { mark?: number }).mark)).toBe(1);
    await banner.getByRole('button', { name: 'Actualizar ahora' }).click();
    await page.waitForFunction(() => (window as unknown as { mark?: number }).mark === undefined);
    await expect(page.getByRole('heading', { name: 'Electronics Lab' })).toBeVisible();
    await expect(banner).toBeHidden();
  } finally {
    await writeFile(SW_FILE, original);
  }
  expect(problems).toEqual([]);
});
