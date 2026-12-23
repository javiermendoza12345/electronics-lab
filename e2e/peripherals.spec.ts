import { expect, test, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { newProject, watchConsole } from './helpers';

/**
 * Componentes y herramientas nuevas en el navegador: la pantalla LCD I2C con su ejemplo,
 * el historial de cambios, organizar, el color de los cables y guardar el esquema como imagen.
 */

const panel = (page: Page) => page.getByRole('region', { name: 'Simulación' });

test('LCD 16×2 I2C: el ejemplo escribe el saludo y la cuenta de segundos', async ({ page }) => {
  const problems = watchConsole(page);
  const { click, place } = await newProject(page, 'Pantalla LCD');
  await place('Arduino Uno', -14, -4); // 5V (-12,10), GND2 (-14,-4), A4 (2,10), A5 (4,10)
  await place('Pantalla LCD', 20, -2); // GND (20,-2), VCC (20,0), SDA (20,2), SCL (20,4)
  await page.keyboard.press('Escape');

  for (const path of [
    [[2, 10], [2, 12], [18, 12], [18, 2], [20, 2]], // A4 → SDA
    [[4, 10], [4, 13], [19, 13], [19, 4], [20, 4]], // A5 → SCL
    [[-12, 10], [-12, 14], [21, 14], [21, 0], [20, 0]], // 5V → VCC
    [[-14, -4], [-14, -6], [20, -6], [20, -2]], // GND → GND
  ] as const) {
    for (const [x, y] of path) await click(x, y);
  }
  await expect(page.getByText('Sin problemas de conexión.')).toBeVisible();

  await panel(page).getByLabel('Análisis').selectOption('interactive');
  await panel(page).getByRole('tab', { name: 'Programa U1' }).click();
  await panel(page).getByLabel('Ejemplo').selectOption({ label: 'Pantalla LCD I2C' });
  await panel(page).getByRole('button', { name: 'Cargar', exact: true }).click();
  await panel(page).getByRole('button', { name: 'Ejecutar' }).click();
  await expect(panel(page).getByRole('status')).toContainText(/En marcha · t = \d/, { timeout: 15_000 });
  await panel(page).getByRole('tab', { name: 'Lecturas' }).click();
  await expect(panel(page).locator('[data-device="LCD1"]')).toContainText('«Hola, mundo!»', { timeout: 10_000 });
  await expect(panel(page).locator('[data-device="LCD1"]')).toContainText(/Segundos: [1-9]/, { timeout: 10_000 });
  await panel(page).getByRole('button', { name: 'Detener' }).click();
  expect(problems).toEqual([]);
});

test('historial, organizar, color de cable e imagen del esquema', async ({ page }) => {
  const problems = watchConsole(page);
  const { click, place } = await newProject(page, 'Herramientas');
  await place('Resistencia', -10, 0);
  await place('Resistencia', 0, 3);
  await page.keyboard.press('Escape');

  // Historial: dos piezas añadidas; volver al estado inicial y rehacer desde la lista.
  await page.getByRole('button', { name: 'Historial de cambios' }).click();
  const history = page.getByRole('menu', { name: 'Historial de cambios' });
  await expect(history.getByRole('menuitem')).toHaveText(['Añadir R2', 'Añadir R1', 'Estado inicial']);
  await history.getByRole('menuitem', { name: 'Estado inicial' }).click();
  await expect(page.getByText('0 componentes ·')).toBeVisible();
  await page.getByRole('button', { name: 'Historial de cambios' }).click();
  await history.getByRole('menuitem', { name: 'Añadir R2' }).click();
  await expect(page.getByText('2 componentes ·')).toBeVisible();

  // Organizar: alinear arriba las dos resistencias y agruparlas.
  await page.keyboard.press('Control+a');
  await page.getByRole('button', { name: 'Organizar' }).click();
  await page.getByRole('menuitem', { name: 'Alinear arriba' }).click();
  await page.getByRole('button', { name: 'Organizar' }).click();
  await page.getByRole('menuitem', { name: /^Agrupar/ }).click();
  await page.getByRole('button', { name: 'Historial de cambios' }).click();
  await expect(history.getByRole('menuitem').first()).toHaveText('Agrupar R1, R2');
  await expect(history.getByRole('menuitem').nth(1)).toHaveText('Mover R2');
  await page.keyboard.press('Escape');

  // Un cable entre las dos, en azul.
  await page.keyboard.press('Escape');
  await click(-4, 0);
  await click(0, 0);
  await page.keyboard.press('Escape');
  await click(-2, 0);
  await page.getByRole('button', { name: 'Color azul' }).click();
  await expect(page.getByRole('button', { name: 'Color azul' })).toHaveAttribute('aria-pressed', 'true');

  // Guardar como SVG y como PNG.
  await page.getByRole('button', { name: 'Guardar imagen' }).click();
  const [svg] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: /SVG/ }).click()]);
  expect(svg.suggestedFilename()).toMatch(/\.svg$/);
  const text = await (await svg.createReadStream()).toArray();
  expect(Buffer.concat(text).toString()).toContain('stroke="#2563eb"');
  await page.getByRole('button', { name: 'Guardar imagen' }).click();
  const [png] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: /PNG/ }).click()]);
  expect(png.suggestedFilename()).toMatch(/\.png$/);
  // Diseño de placa para calcar: PDF de varias hojas a tamaño real.
  await page.getByRole('button', { name: 'Guardar imagen' }).click();
  const [pcb] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: /Placa para calcar/ }).click()]);
  expect(pcb.suggestedFilename()).toMatch(/-placa\.pdf$/);
  const pdf = Buffer.concat(await (await pcb.createReadStream()).toArray()).toString('latin1');
  expect(pdf.startsWith('%PDF-')).toBe(true);
  expect(pdf.match(/\/Type \/Page /g)).toHaveLength(4);
  // Gerber para fabricar: un ZIP con las capas y los taladros.
  await page.getByRole('button', { name: 'Guardar imagen' }).click();
  const [gerber] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: /Gerber/ }).click()]);
  expect(gerber.suggestedFilename()).toMatch(/-gerber\.zip$/);
  const zipText = Buffer.concat(await (await gerber.createReadStream()).toArray()).toString('latin1');
  expect(zipText.startsWith('PK')).toBe(true);
  for (const layer of ['-B_Cu.gbl', '-F_Silkscreen.gto', '-Edge_Cuts.gm1', '.drl']) expect(zipText).toContain(layer);
  // Vista 3D de la placa montada: se abre en un diálogo y se cierra con Esc.
  await page.getByRole('button', { name: 'Guardar imagen' }).click();
  await page.getByRole('menuitem', { name: /3D/ }).click();
  const viewer = page.getByRole('dialog', { name: 'Placa montada en 3D' });
  await expect(viewer).toBeVisible();
  await viewer.getByRole('button', { name: 'Cobre (abajo)' }).click();
  await page.keyboard.press('Escape');
  await expect(viewer).toBeHidden();
  // Diseño a dos caras: plano de tierra, revisión de reglas y lista de materiales.
  await page.getByRole('button', { name: 'Guardar imagen' }).click();
  await page.getByRole('menuitem', { name: /dos caras/ }).click();
  const studio = page.getByRole('dialog', { name: 'Diseño de placa' });
  await expect(studio.getByRole('status')).toContainText('Sin errores');
  await studio.getByRole('button', { name: 'Materiales' }).click();
  await studio.getByLabel('Precio unitario de R1, R2').fill('0.5');
  await studio.getByLabel('Precio unitario de R1, R2').press('Tab');
  await expect(studio.getByText('Total: $1.00 USD')).toBeVisible();
  const [csv] = await Promise.all([page.waitForEvent('download'), studio.getByRole('button', { name: 'CSV' }).click()]);
  expect(csv.suggestedFilename()).toMatch(/-materiales\.csv$/);
  const [gerber2] = await Promise.all([page.waitForEvent('download'), studio.getByRole('button', { name: 'Gerber para fabricar' }).click()]);
  expect(Buffer.concat(await (await gerber2.createReadStream()).toArray()).toString('latin1')).toContain('-F_Cu.gtl');
  await studio.getByRole('button', { name: 'Ver en 3D' }).click();
  await expect(viewer).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(viewer).toBeHidden();
  await expect(studio).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(studio).toBeHidden();
  expect(problems).toEqual([]);
});

test('DHT22, OLED y NEMA 17: el sketch con bibliotecas de Adafruit compila y mueve la aguja', async ({ page }) => {
  test.setTimeout(120_000);
  const problems = watchConsole(page);
  await page.goto('/');
  await page.getByTestId('import-input').setInputFiles(fileURLToPath(new URL('./fixtures/termometro-oled-nema17.elab.json', import.meta.url)));
  await page.getByRole('link', { name: /Termómetro con DHT22/ }).click();
  await panel(page).getByRole('button', { name: 'Ejecutar' }).click();
  await expect(panel(page).getByRole('status')).toContainText(/En marcha · t = \d/, { timeout: 60_000 });
  await panel(page).getByRole('tab', { name: 'Lecturas' }).click();
  await expect(panel(page).locator('[data-device="OLED1"]')).toHaveText('imagen de 128×64 puntos', { timeout: 20_000 });
  // 23,4 °C → 47 pasos de 1,8°.
  await expect(panel(page).locator('[data-device="M1"]')).toHaveText('85° · paso completo', { timeout: 20_000 });
  await panel(page).getByRole('tab', { name: 'Mandos' }).click();
  await panel(page).locator('[data-sensor="U2:t"]').fill('-10');
  await panel(page).getByRole('tab', { name: 'Lecturas' }).click();
  await expect(panel(page).locator('[data-device="M1"]')).toHaveText('-36° · paso completo', { timeout: 20_000 });
  await panel(page).getByRole('button', { name: 'Detener' }).click();
  expect(problems).toEqual([]);
});

test('puerta con RFID, teclado y L298N: la tarjeta o la clave mueven el motor en los dos sentidos', async ({ page }) => {
  test.setTimeout(120_000);
  const problems = watchConsole(page);
  await page.goto('/');
  await page.getByTestId('import-input').setInputFiles(fileURLToPath(new URL('./fixtures/puerta-rfid-teclado-l298n.elab.json', import.meta.url)));
  await page.getByRole('link', { name: /Puerta con tarjeta RFID/ }).click();
  await panel(page).getByRole('button', { name: 'Ejecutar' }).click();
  await expect(panel(page).getByRole('status')).toContainText(/En marcha · t = \d/, { timeout: 60_000 });
  const tab = (name: string) => panel(page).getByRole('tab', { name }).click();
  const driver = panel(page).locator('[data-device="U3"]');

  await tab('Mandos');
  await panel(page).getByRole('button', { name: 'Tarjeta', exact: true }).click();
  await tab('Lecturas');
  await expect(driver).toContainText('A: adelante', { timeout: 20_000 });
  await expect(driver).toContainText('A: atrás', { timeout: 30_000 });
  await expect(driver).toContainText('A: freno', { timeout: 30_000 });

  await tab('Mandos');
  await panel(page).getByRole('button', { name: 'Nada', exact: true }).click();
  // Cada tecla se mantiene y se suelta un rato de tiempo simulado, que en CI va más despacio que el reloj.
  const seconds = async () => Number(/t = ([\d.]+)/.exec(await panel(page).getByRole('status').innerText())?.[1]);
  const advance = async (dt: number) => {
    const from = await seconds();
    await expect.poll(seconds, { timeout: 20_000, intervals: [50] }).toBeGreaterThan(from + dt);
  };
  for (const key of ['1', '2', '3', '4', '#']) {
    await panel(page).getByRole('button', { name: `Tecla ${key} de KP1` }).hover();
    await page.mouse.down();
    await advance(0.15);
    await page.mouse.up();
    await advance(0.15);
  }
  await tab('Lecturas');
  await expect(driver).toContainText('A: adelante', { timeout: 20_000 });
  await panel(page).getByRole('button', { name: 'Detener' }).click();
  expect(problems).toEqual([]);
});

test('estación: el encoder cambia la cifra del 74HC595 y los tres sensores responden', async ({ page }) => {
  test.setTimeout(120_000);
  const problems = watchConsole(page);
  await page.goto('/');
  await page.getByTestId('import-input').setInputFiles(fileURLToPath(new URL('./fixtures/estacion-encoder-74hc595.elab.json', import.meta.url)));
  await page.getByRole('link', { name: /Estación con encoder/ }).click();
  await panel(page).getByRole('button', { name: 'Ejecutar' }).click();
  await expect(panel(page).getByRole('status')).toContainText(/En marcha · t = \d/, { timeout: 60_000 });
  // El programa ya está contando pasos cuando escribe la primera línea.
  await panel(page).getByRole('tab', { name: 'Monitor serie U1' }).click();
  await expect(panel(page).getByText(/21\.5 C {2}X 15/)).toBeVisible({ timeout: 20_000 });
  await panel(page).getByRole('tab', { name: 'Mandos' }).click();
  for (let i = 0; i < 2; i++) await panel(page).getByRole('button', { name: 'Girar ENC1 un paso a la derecha' }).click();
  await panel(page).getByRole('tab', { name: 'Lecturas' }).click();
  await expect(panel(page).locator('[data-device="ENC1"]')).toContainText('posición 2', { timeout: 20_000 });
  // Un 2 en el display: segmentos a, b, d, e y g.
  await expect(panel(page).locator('[data-device="U2"]')).toContainText('11011010', { timeout: 20_000 });
  await panel(page).getByRole('button', { name: 'Detener' }).click();
  expect(problems).toEqual([]);
});
