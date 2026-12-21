import { expect, type Page } from '@playwright/test';

/** Recoge errores de consola y violaciones de CSP para comprobar que no hay ninguno. */
export function watchConsole(page: Page): string[] {
  const problems: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(m.text());
  });
  page.on('pageerror', (e) => problems.push(e.message));
  return problems;
}

/** Proyecto vacío: el lienzo centra el origen con zoom 150 %, es decir, 15 px por unidad. */
export async function gridMapper(page: Page) {
  const box = await page.getByTestId('circuit-canvas').boundingBox();
  if (!box) throw new Error('sin lienzo');
  const scale = 15;
  return (x: number, y: number) => ({ x: box.x + box.width / 2 + x * scale, y: box.y + box.height / 2 + y * scale });
}

/**
 * Konva redibuja (y actualiza su mapa de zonas sensibles) en el siguiente frame. Una
 * persona nunca hace clic antes, pero Playwright sí: tras girar una pieza con «r», un clic
 * inmediato sobre su pin nuevo podía caer en el mapa anterior.
 */
export async function nextFrames(page: Page): Promise<void> {
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}

export async function newProject(page: Page, name: string) {
  await page.goto('/');
  await page.getByLabel('Nombre del nuevo circuito').fill(name);
  await page.getByRole('button', { name: 'Nuevo proyecto' }).click();
  await expect(page.getByTestId('circuit-canvas').locator('canvas').first()).toBeVisible();
  await page.waitForTimeout(200); // encuadre inicial
  const at = await gridMapper(page);
  const click = async (x: number, y: number) => {
    const p = at(x, y);
    await nextFrames(page);
    await page.mouse.click(p.x, p.y);
  };
  const place = async (component: string, x: number, y: number) => {
    await page.getByRole('button', { name: new RegExp(`^${component}`) }).first().click();
    await click(x, y);
  };
  return { at, click, place };
}

export const netlistText = (page: Page) => page.getByRole('region', { name: 'Netlist' }).innerText();
export const netLines = async (page: Page) =>
  (await page.getByRole('region', { name: 'Netlist' }).locator('[data-net]').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());

export async function waitSaved(page: Page) {
  await expect(page.getByRole('status').filter({ hasText: 'Guardado en este navegador' })).toBeVisible();
}

/** Resumen del editor para los mensajes de fallo: recuento de elementos, avisos y pistas. */
export async function describeEditor(page: Page): Promise<string> {
  const counts = await page.getByText(/componentes ·/).innerText().catch(() => '?');
  const alerts = await page.getByRole('alert').allInnerTexts();
  const status = await page.getByRole('status').allInnerTexts();
  return `editor: ${counts} | avisos: ${JSON.stringify(alerts)} | estado: ${JSON.stringify(status)}`;
}

/** El profesor crea un examen de `minutes` minutos con el reto del divisor y devuelve su enlace. */
export async function createExam(page: Page, minutes: string): Promise<string> {
  await page.goto('/#/profesor');
  await page.getByLabel('Proyecto', { exact: true }).selectOption('challenge:divisor-3v3');
  await page.getByLabel('Es un examen con tiempo límite').check();
  await page.getByLabel('Duración (minutos)').fill(minutes);
  await page.getByRole('button', { name: 'Crear enlace de la tarea' }).click();
  return page.getByLabel('Enlace de la tarea').inputValue();
}
