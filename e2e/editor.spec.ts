import { expect, test, type Page } from '@playwright/test';

/**
 * Criterios de salida de la Fase 2 en un navegador real, sobre la build de producción:
 * el esquema dibujado con el ratón produce la netlist correcta, se guarda en IndexedDB,
 * y exportar e importar no pierde nada. Además, la aplicación abre sin conexión.
 */

/** Recoge errores de consola y violaciones de CSP para comprobar que no hay ninguno. */
function watchConsole(page: Page): string[] {
  const problems: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(m.text());
  });
  page.on('pageerror', (e) => problems.push(e.message));
  return problems;
}

/** Proyecto vacío: el lienzo centra el origen con zoom 150 %, es decir, 15 px por unidad. */
async function gridMapper(page: Page) {
  const box = await page.getByTestId('circuit-canvas').boundingBox();
  if (!box) throw new Error('sin lienzo');
  const scale = 15;
  return (x: number, y: number) => ({ x: box.x + box.width / 2 + x * scale, y: box.y + box.height / 2 + y * scale });
}

async function newProject(page: Page, name: string) {
  await page.goto('/');
  await page.getByLabel('Nombre del nuevo circuito').fill(name);
  await page.getByRole('button', { name: 'Nuevo proyecto' }).click();
  await expect(page.getByTestId('circuit-canvas').locator('canvas').first()).toBeVisible();
  await page.waitForTimeout(200); // encuadre inicial
  const at = await gridMapper(page);
  const click = async (x: number, y: number) => {
    const p = at(x, y);
    await page.mouse.click(p.x, p.y);
  };
  const place = async (component: string, x: number, y: number) => {
    await page.getByRole('button', { name: new RegExp(`^${component}`) }).first().click();
    await click(x, y);
  };
  return { at, click, place };
}

const netlistText = (page: Page) => page.getByRole('region', { name: 'Netlist' }).innerText();
const netLines = async (page: Page) =>
  (await page.getByRole('region', { name: 'Netlist' }).locator('[data-net]').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());

async function waitSaved(page: Page) {
  await expect(page.getByRole('status').filter({ hasText: 'Guardado en este navegador' })).toBeVisible();
}

test('dibujar un divisor con derivación en T, etiqueta y giro produce la netlist correcta', async ({ page }) => {
  const problems = watchConsole(page);
  const { click, place, at } = await newProject(page, 'Divisor E2E');

  // V1 vertical con + en (-20,-6) y − en (-20,0); R1 de (-10,-6) a (-4,-6); R2 de (4,-6) a (10,-6).
  await place('Fuente de tensión continua', -20, -6);
  await place('Resistencia', -10, -6);
  await place('Resistencia', 4, -6);
  await place('Tierra', -20, 8);

  await click(-20, -6); // pin V1.+
  await click(-10, -6); // pin R1.1
  await click(-4, -6);
  await click(4, -6);
  await click(-20, 0);
  await click(-20, 8);
  await click(10, -6); // R2.2 -> codo -> tierra
  await click(10, 8);
  await click(-20, 8);
  expect(await netLines(page)).toEqual(['0 (GND): V1.−, R2.2, GND1.GND', 'N001: V1.+, R1.1', 'N002: R1.2, R2.1']);
  await expect(page.getByText('Sin problemas de conexión.')).toBeVisible();

  // R3 girada 90°: sus pines quedan en (0,2) y (0,8). Se une al cable R1-R2 en (0,-6).
  await place('Resistencia', -3, 5);
  await page.keyboard.press('r');
  await page.keyboard.press('Escape');
  await click(0, 2); // pin superior de R3
  await click(0, -6); // sobre el cable: crea una unión
  await click(0, 8); // pin inferior de R3
  await click(-10, 8); // sobre el cable de tierra
  expect(await netLines(page)).toEqual(['0 (GND): V1.−, R2.2, GND1.GND, R3.2', 'N001: V1.+, R1.1', 'N002: R1.2, R2.1, R3.1']);

  // Etiqueta de red sobre la unión superior: la red pasa a llamarse VOUT.
  await page.keyboard.press('l');
  await click(0, -6);
  const name = page.getByLabel('Nombre de red');
  await name.fill('VOUT');
  await name.press('Enter');
  await expect.poll(() => netLines(page)).toContain('VOUT: R1.2, R2.1, R3.1');

  // Editar una propiedad con prefijo de ingeniería.
  const r1 = at(-7, -6);
  await page.mouse.click(r1.x, r1.y);
  const value = page.getByLabel('Resistencia', { exact: true });
  await value.fill('4k7');
  await value.press('Enter');
  await expect(page.getByLabel('Resistencia', { exact: true })).toHaveValue('4.7 kΩ');
  await expect(page.getByRole('alert')).toHaveCount(0);

  // Borrar R3 y deshacer: la conectividad vuelve exactamente.
  const r3 = at(-0.6, 5);
  await page.mouse.click(r3.x, r3.y);
  await page.keyboard.press('Delete');
  await expect.poll(() => netLines(page)).toContain('VOUT: R1.2, R2.1');
  await page.keyboard.press('Control+z');
  await expect.poll(() => netLines(page)).toContain('VOUT: R1.2, R2.1, R3.1');

  // Persistencia: tras recargar, el proyecto sigue igual.
  await waitSaved(page);
  await page.reload();
  await expect.poll(() => netLines(page)).toEqual([
    '0 (GND): V1.−, R2.2, GND1.GND, R3.2',
    'N001: V1.+, R1.1',
    'VOUT: R1.2, R2.1, R3.1',
  ]);
  expect(problems).toEqual([]);
});

test('selección por rectángulo, mover el grupo y copiar/pegar conservan las conexiones', async ({ page }) => {
  const problems = watchConsole(page);
  const { click, place, at } = await newProject(page, 'Grupo E2E');
  await place('Resistencia', -10, 0);
  await place('Condensador', 2, 0);
  await click(-4, 0);
  await click(2, 0);
  const before = await netLines(page);

  // Rectángulo que contiene ambos componentes y el cable.
  const a = at(-12, -3);
  const b = at(10, 3);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByText('3 elementos seleccionados')).toBeVisible();

  // Arrastrar el grupo 4 unidades hacia abajo.
  const grab = at(-7, 0);
  const drop = at(-7, 4);
  await page.mouse.move(grab.x, grab.y);
  await page.mouse.down();
  await page.mouse.move(drop.x, drop.y, { steps: 5 });
  await page.mouse.up();
  expect(await netLines(page)).toEqual(before);
  const c1 = at(5, 4);
  await page.mouse.click(c1.x, c1.y);
  await expect(page.getByText('posición (2, 4)')).toBeVisible();

  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  const lines = await netLines(page);
  expect(lines).toHaveLength(6);
  expect(lines.filter((l) => /R1\.2, C1\.1|R2\.2, C2\.1/.test(l))).toHaveLength(2);
  expect(problems).toEqual([]);
});

test('exportar e importar en otro navegador no pierde nada', async ({ page, browser }) => {
  const { click, place } = await newProject(page, 'Filtro RC');
  await place('Fuente de tensión alterna', -14, -6);
  await place('Resistencia', -6, -6);
  await place('Condensador', 4, -6);
  await place('Tierra', -14, 6);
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
  const original = await netLines(page);
  expect(original).toHaveLength(3);
  await waitSaved(page);

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exportar' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('filtro-rc.elab.json');
  const file = await download.path();

  // Otro contexto = otro IndexedDB vacío, como abrir el archivo en otro equipo.
  const other = await browser.newContext();
  const page2 = await other.newPage();
  const problems = watchConsole(page2);
  await page2.goto('/');
  await page2.getByTestId('import-input').setInputFiles(file);
  await expect(page2.getByText('Importado "Filtro RC".')).toBeVisible();
  await page2.getByRole('link', { name: /Filtro RC/ }).click();
  await expect.poll(() => netLines(page2)).toEqual(original);
  expect(await netlistText(page2)).toContain('Sin problemas de conexión.');

  // Un archivo manipulado se rechaza con un mensaje claro.
  const fs = await import('node:fs/promises');
  const tampered = (await fs.readFile(file, 'utf8')).replace('"amplitude": 1', '"amplitude": 2');
  await page2.goto('/');
  await page2.getByTestId('import-input').setInputFiles({ name: 'roto.elab.json', mimeType: 'application/json', buffer: Buffer.from(tampered) });
  await expect(page2.getByRole('alert')).toContainText('huella SHA-256');
  expect(problems).toEqual([]);
  await other.close();
});

test('funciona sin conexión tras la primera carga, motor ngspice incluido', async ({ page, context }) => {
  const problems = watchConsole(page);
  await page.goto('/');
  await expect(page.getByText('Disponible sin conexión')).toBeVisible({ timeout: 30_000 });
  await page.getByLabel('Nombre del nuevo circuito').fill('Offline');
  await page.getByRole('button', { name: 'Nuevo proyecto' }).click();
  await expect(page.getByTestId('circuit-canvas')).toBeVisible();
  await page.goto('/');

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Electronics Lab' })).toBeVisible();
  await page.getByRole('link', { name: /Offline/ }).click();
  await expect(page.getByTestId('circuit-canvas').locator('canvas').first()).toBeVisible();
  await page.goto('/');
  await page.getByText('Diagnóstico del motor de simulación').click();
  await page.getByRole('button', { name: 'Ejecutar simulación' }).click();
  await expect(page.getByText('6.000000 V')).toBeVisible({ timeout: 30_000 });
  await context.setOffline(false);
  expect(problems).toEqual([]);
});
