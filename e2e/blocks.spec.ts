import { expect, test, type Page } from '@playwright/test';
import { newProject, waitSaved, watchConsole } from './helpers';

/**
 * Programar con bloques: Blockly con la CSP estricta de producción. Lo que se arrastra se
 * convierte en código Arduino, se compila en el navegador y corre en el circuito.
 */

const panel = (page: Page) => page.getByRole('region', { name: 'Simulación' });
const pane = (page: Page) => page.getByTestId('blocks-pane');
const category = (page: Page, name: string) => pane(page).locator('.blocklyToolboxCategory').filter({ hasText: name });
/** Los bloques del programa, sin los del cajón ni los de la papelera. */
const program = (page: Page) => pane(page).locator('.blocklyBlockCanvas').filter({ hasText: 'por siempre' });
const codeText = (page: Page) => pane(page).getByTestId('code-editor').evaluate((host) => (host.shadowRoot?.querySelector('.cm-content') as HTMLElement | null)?.innerText ?? '');

async function openBlocks(page: Page, name: string) {
  const { place } = await newProject(page, name);
  await place('Arduino Uno', -14, -6);
  await page.keyboard.press('Escape');
  await panel(page).getByLabel('Análisis').selectOption('interactive');
  await panel(page).getByRole('tab', { name: 'Programa U1' }).click();
  await panel(page).getByRole('button', { name: 'Bloques', exact: true }).click();
  await expect(pane(page).locator('.blocklyToolbox')).toBeVisible();
}

/** Arrastra el primer bloque del cajón con ese texto hasta el hueco de «por siempre». */
async function dragIntoLoop(page: Page, from: string, block: string) {
  // Con la categoría ya abierta, otro clic la cerraría.
  if (!(await pane(page).locator('.blocklyToolboxSelected').filter({ hasText: from }).count())) await category(page, from).click();
  const source = pane(page).locator('.blocklyFlyout .blocklyDraggable').filter({ hasText: block }).first();
  await expect(source).toBeVisible();
  const loop = pane(page).locator('.blocklyBlockCanvas .blocklyDraggable').filter({ hasText: 'por siempre' }).first();
  const a = await source.boundingBox();
  const b = await loop.boundingBox();
  if (!a || !b) throw new Error('sin bloque');
  await page.mouse.move(a.x + 8, a.y + 14);
  await page.mouse.down();
  await page.mouse.move(a.x + 60, a.y + 40, { steps: 4 });
  // La esquina del bloque, a la altura del hueco que hay bajo el título.
  await page.mouse.move(b.x + 22, b.y + 62, { steps: 8 });
  await page.mouse.up();
}

test('arrastrar bloques genera código, se guarda y corre en el circuito', async ({ page }) => {
  const problems = watchConsole(page);
  await openBlocks(page, 'Con bloques');

  await dragIntoLoop(page, 'Control', 'esperar');
  await expect.poll(() => codeText(page)).toContain('delay(1000);');
  await dragIntoLoop(page, 'Pines', 'cambiar el pin');
  await expect.poll(() => codeText(page)).toMatch(/pinMode\(13, OUTPUT\);[\s\S]*digitalWrite\(13, !digitalRead\(13\)\);\s*delay\(1000\);/);

  // Suprimir y deshacer actúan en los bloques, no en el circuito de detrás.
  await page.keyboard.press('Delete');
  await expect.poll(() => codeText(page)).not.toContain('digitalRead');
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => codeText(page)).toContain('digitalRead');

  await pane(page).getByRole('button', { name: 'Probar en el circuito' }).click();
  await expect(panel(page).getByRole('status').first()).toContainText(/En marcha · t = \d/, { timeout: 60_000 });
  await expect(panel(page).getByTestId('program-status')).toHaveText('Programa cargado: compilado de los bloques.');
  await panel(page).getByRole('button', { name: 'Detener' }).click();

  await waitSaved(page);
  await page.reload();
  await expect(program(page)).toContainText('cambiar el pin');
  expect(problems).toEqual([]);
});

test('un ejemplo, el paso a código y la vuelta a los bloques', async ({ page }) => {
  const problems = watchConsole(page);
  await openBlocks(page, 'Ejemplos de bloques');
  await pane(page).getByRole('button', { name: 'Volver al circuito' }).click();
  await panel(page).getByLabel('Ejemplo').selectOption({ label: 'Alarma de distancia' });
  await panel(page).getByRole('button', { name: 'Cargar', exact: true }).click();
  await expect(program(page)).toContainText('distancia en cm');

  // El código se puede seguir a mano; volver a los bloques avisa solo si se ha cambiado.
  await panel(page).getByRole('button', { name: 'Código', exact: true }).click();
  await expect(pane(page)).toHaveCount(0);
  await panel(page).getByRole('button', { name: 'Bloques', exact: true }).click();
  await expect(program(page)).toContainText('distancia en cm');
  await pane(page).getByRole('button', { name: 'Volver al circuito' }).click();
  await panel(page).getByRole('button', { name: 'Código', exact: true }).click();
  await panel(page).getByLabel('Ejemplo').selectOption({ label: 'Eco serie' });
  await panel(page).getByRole('button', { name: 'Cargar', exact: true }).click();
  await panel(page).getByRole('button', { name: 'Bloques', exact: true }).click();
  await expect(panel(page).getByRole('alert')).toContainText('no se puede convertir en bloques');
  await panel(page).getByRole('button', { name: 'Sustituir el código' }).click();
  await expect.poll(() => codeText(page)).toContain('distanciaCm(9, 10)');
  expect(problems).toEqual([]);
});

test('crear una variable y usarla, en el tema oscuro', async ({ page }) => {
  const problems = watchConsole(page);
  await page.addInitScript(() => localStorage.setItem('elab.theme', 'dark'));
  await openBlocks(page, 'Variables');
  await category(page, 'Variables').click();
  await pane(page).getByText('Crear variable').click();
  await page.locator('dialog.blocklyDialog input').fill('contraseña');
  await page.keyboard.press('Enter');
  await dragIntoLoop(page, 'Variables', 'establecer');
  await expect.poll(() => codeText(page)).toMatch(/long contrasena = 0;[\s\S]*contrasena = 0;/);
  expect(problems).toEqual([]);
});

test('el cajón de bloques queda por debajo de las ventanas que se abren encima', async ({ page }) => {
  await openBlocks(page, 'Ventana sobre bloques');
  await pane(page).getByRole('button', { name: 'Volver al circuito' }).click();
  // Ventana baja, como la de una pantalla ampliada al 150 %: el diálogo cubre parte del cajón.
  await page.setViewportSize({ width: 1280, height: 660 });
  const toolbox = pane(page).locator('.blocklyToolbox');
  await expect(toolbox).toBeVisible();
  await page.getByRole('button', { name: 'Crear un circuito desde una tabla de verdad' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  // Con la ventana abierta, ningún punto del cajón debe recibir el ratón.
  const onTop = await toolbox.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const ys = Array.from({ length: 9 }, (_, i) => box.top + (box.height * (i + 1)) / 10);
    return ys.filter((y) => el.contains(document.elementFromPoint(box.left + box.width / 2, y))).length;
  });
  expect(onTop).toBe(0);
});
