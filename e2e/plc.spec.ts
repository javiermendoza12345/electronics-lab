import { expect, test, type Page } from '@playwright/test';
import { watchConsole } from './helpers';

/**
 * Criterios de salida de la Fase 6 en un navegador real: el PLC (intérprete en un Worker)
 * gobierna el arranque-paro de un motor y un semáforo, con el programa en Ladder, FBD y ST.
 */

async function newPlcProject(page: Page, name: string) {
  await page.goto('/');
  await page.getByLabel('Nombre del nuevo circuito').fill(name);
  await page.getByLabel('Tipo de proyecto').selectOption('plc');
  await page.getByRole('button', { name: 'Nuevo proyecto' }).click();
  await expect(page.getByRole('tab', { name: 'Ladder (LD)' })).toHaveAttribute('aria-selected', 'true');
}

const output = (page: Page, address: string) => page.locator(`[data-io="${address}"]`);
const lamp = (page: Page, name: string) => page.locator(`[data-lamp="${name}"]`);

async function run(page: Page) {
  await page.getByRole('button', { name: 'RUN' }).click();
  await expect(page.getByTestId('plc-status')).toContainText('RUN · t', { timeout: 10_000 });
}

async function stop(page: Page) {
  await page.getByRole('button', { name: 'STOP' }).click();
  await expect(page.getByTestId('plc-status')).toHaveText('STOP');
}

/** Pulsa y suelta un pulsador del proceso (se mantiene 150 ms, más de diez ciclos del PLC). */
async function press(page: Page, name: RegExp) {
  await page.getByRole('button', { name }).hover();
  await page.mouse.down();
  await page.waitForTimeout(150);
  await page.mouse.up();
}

test('arranque-paro: el mismo ejemplo en Ladder, FBD y ST gobierna el motor', async ({ page }) => {
  const problems = watchConsole(page);
  await newPlcProject(page, 'Motor');
  await page.getByRole('button', { name: 'Cargar ejemplo' }).click();
  await expect(page.getByText('El programa compila sin errores.')).toBeVisible();

  for (const tab of ['Ladder (LD)', 'Bloques (FBD)', 'Texto estructurado (ST)']) {
    await page.getByRole('tab', { name: tab }).click();
    await run(page);
    await expect(output(page, '%QX0.0')).toHaveAttribute('data-on', 'false');
    await press(page, /^Marcha \(NA\)/);
    // Enclavado: sigue en marcha después de soltar el pulsador.
    await expect(output(page, '%QX0.0')).toHaveAttribute('data-on', 'true');
    await expect(lamp(page, 'marcha')).toHaveAttribute('data-on', 'true');
    await page.waitForTimeout(200);
    await expect(output(page, '%QX0.0')).toHaveAttribute('data-on', 'true');
    await press(page, /^Paro \(NC\)/);
    await expect(output(page, '%QX0.0')).toHaveAttribute('data-on', 'false');
    // Con el térmico disparado, la marcha no arranca y se enciende el piloto de avería.
    await page.getByRole('switch', { name: /relé térmico/ }).click();
    await press(page, /^Marcha \(NA\)/);
    await expect(lamp(page, 'avería')).toHaveAttribute('data-on', 'true');
    await expect(output(page, '%QX0.0')).toHaveAttribute('data-on', 'false');
    await page.getByRole('switch', { name: /relé térmico/ }).click();
    await expect(lamp(page, 'avería')).toHaveAttribute('data-on', 'false');
    await stop(page);
  }
  expect(problems).toEqual([]);
});

test('semáforo: verde, ámbar y rojo con paso de peatones, en tiempo real', async ({ page }) => {
  const problems = watchConsole(page);
  await newPlcProject(page, 'Semáforo');
  await page.getByLabel('Ejemplo').selectOption({ label: 'Semáforo con paso de peatones' });
  await page.getByRole('button', { name: 'Cargar ejemplo' }).click();
  await expect(page.getByRole('combobox', { name: 'Proceso' })).toHaveValue('traffic-light');
  await page.getByRole('tab', { name: 'Bloques (FBD)' }).click();
  await run(page);
  await expect(lamp(page, 'rojo')).toHaveAttribute('data-on', 'true');
  await page.getByRole('switch', { name: /^Marcha/ }).click();
  await expect(lamp(page, 'verde')).toHaveAttribute('data-on', 'true');
  await expect(lamp(page, 'peatones rojo')).toHaveAttribute('data-on', 'true');
  // 5 s de verde y 2 s de ámbar.
  await expect(lamp(page, 'ámbar')).toHaveAttribute('data-on', 'true', { timeout: 7_000 });
  await expect(lamp(page, 'verde')).toHaveAttribute('data-on', 'false');
  await expect(lamp(page, 'peatones verde')).toHaveAttribute('data-on', 'true', { timeout: 4_000 });
  await expect(lamp(page, 'rojo')).toHaveAttribute('data-on', 'true');
  await expect(page.getByRole('cell', { name: 'T1.Q' })).toBeVisible();
  await stop(page);
  expect(problems).toEqual([]);
});

test('Ladder dibujado a mano: un contacto y una bobina, y el error de una celda sin variable', async ({ page }) => {
  const problems = watchConsole(page);
  await newPlcProject(page, 'Escalón');
  await page.getByRole('combobox', { name: 'Proceso' }).selectOption('none');
  await page.getByRole('button', { name: 'Nuevo escalón' }).click();
  await page.locator('[data-cell="1:1:1"]').click();
  await page.getByRole('button', { name: 'Contacto normalmente abierto' }).click();
  await expect(page.getByLabel('Errores de compilación')).toContainText('Escalón 1, celda 1:1:1: Falta la variable o la dirección.');
  await page.getByLabel('Variable o dirección').fill('%IX0.0');
  for (let c = 2; c <= 7; c++) {
    await page.locator(`[data-cell="1:1:${c}"]`).click();
    await page.getByRole('button', { name: 'Cable horizontal' }).click();
  }
  await page.locator('[data-cell="1:1:8"]').click();
  await page.getByRole('button', { name: 'Bobina', exact: true }).click();
  await page.getByLabel('Variable o dirección').fill('%QX0.0');
  await expect(page.getByText('El programa compila sin errores.')).toBeVisible();

  await run(page);
  await expect(page.locator('[data-cell="1:1:8"]')).toHaveAttribute('data-power', 'false');
  await page.getByRole('switch', { name: 'Entrada %IX0.0' }).click();
  await expect(page.locator('[data-cell="1:1:8"]')).toHaveAttribute('data-power', 'true');
  await expect(output(page, '%QX0.0')).toHaveAttribute('data-on', 'true');
  await stop(page);
  expect(problems).toEqual([]);
});

test('un bucle sin fin en ST para el PLC con el perro guardián y dice la línea', async ({ page }) => {
  await newPlcProject(page, 'Bucle');
  await page.getByRole('tab', { name: 'Texto estructurado (ST)' }).click();
  const editor = page.getByTestId('code-editor');
  await editor.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('PROGRAM bucle\nVAR\nn : INT;\nEND_VAR\nWHILE TRUE DO\nn := n + 1;\nEND_WHILE;\nEND_PROGRAM\n');
  await expect(page.getByText('El programa compila sin errores.')).toBeVisible();
  await page.getByRole('button', { name: 'RUN' }).click();
  await expect(page.getByRole('alert')).toContainText('PLC en STOP por un fallo: Línea 5: el ciclo superó');
  await expect(page.getByTestId('plc-status')).toHaveText('STOP por fallo');
});
