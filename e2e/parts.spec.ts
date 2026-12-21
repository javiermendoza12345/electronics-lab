import { expect, test } from '@playwright/test';
import { UA741_LIB } from '../packages/analog/src/fixtures/ua741';
import { netlistText, newProject, waitSaved, watchConsole } from './helpers';

test('importar modelos SPICE de fabricante, colocarlos y conservarlos al recargar', async ({ page }) => {
  const problems = watchConsole(page);
  const { click } = await newProject(page, 'Piezas SPICE');
  await page.getByRole('button', { name: 'Importar modelo SPICE' }).click();
  const dialog = page.getByRole('dialog', { name: 'Importar modelos SPICE' });
  await dialog.getByLabel('Texto de la biblioteca SPICE').fill(UA741_LIB);
  await dialog.getByRole('button', { name: 'Leer y probar' }).click();
  // Las cuatro piezas pasan la prueba en ngspice (el uA741 usa fuentes POLY convertidas).
  await expect(dialog.getByText('Funciona', { exact: true })).toHaveCount(4, { timeout: 30_000 });
  await dialog.getByLabel('Importar RPARAM').uncheck();
  await dialog.getByRole('button', { name: 'Añadir 3 piezas a mi biblioteca' }).click();
  await expect(dialog).toBeHidden();

  const library = page.getByRole('complementary', { name: 'Biblioteca de componentes' });
  await library.getByRole('button', { name: /^uA741/ }).click();
  await click(0, 0);
  await expect(page.getByLabel('Referencia')).toHaveValue('U1');
  await expect(netlistText(page)).resolves.toContain('U1');

  await waitSaved(page);
  await page.reload();
  await expect(page.getByRole('complementary', { name: 'Biblioteca de componentes' }).getByRole('button', { name: /^1N4148/ })).toBeVisible();
  await expect(netlistText(page)).resolves.toContain('U1');
  await expect(page.getByText(/no disponible/)).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('crear una pieza propia: modelo, pines y símbolo, probada en ngspice', async ({ page }) => {
  const problems = watchConsole(page);
  const { click } = await newProject(page, 'Pieza propia');
  await page.getByRole('button', { name: 'Nueva pieza' }).click();
  const dialog = page.getByRole('dialog', { name: 'Nueva pieza' });
  await dialog.getByLabel('Nombre de la pieza').fill('Filtro RC');
  await dialog.getByLabel('Prefijo de referencia').fill('FL');
  // Un pin más en el símbolo y el puerto «masa» a ese pin.
  await dialog.getByRole('button', { name: /^Pin \(clic/ }).click();
  const box = await dialog.getByRole('application', { name: 'Símbolo de la pieza' }).boundingBox();
  if (!box) throw new Error('sin símbolo');
  await page.mouse.click(box.x + box.width / 2, box.y + box.height - 20);
  await dialog.getByLabel('Pin para el puerto masa').selectOption('P4');
  await dialog.getByRole('button', { name: 'Probar y guardar' }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });

  const library = page.getByRole('complementary', { name: 'Biblioteca de componentes' });
  await library.getByRole('button', { name: /^Filtro RC/ }).click();
  await click(0, 0);
  await expect(page.getByLabel('Referencia')).toHaveValue('FL1');
  // El parámetro del subcircuito se cambia en Propiedades.
  await expect(page.getByLabel('R', { exact: true })).toBeVisible();
  expect(problems).toEqual([]);
});

test('crear un bloque reutilizable con la selección y colocarlo', async ({ page }) => {
  const problems = watchConsole(page);
  const { place, click } = await newProject(page, 'Bloques');
  await place('Puerto de bloque', -8, 0);
  await place('Resistencia', 0, 0);
  await place('Puerto de bloque', 10, 0);
  const portName = page.getByLabel('Nombre del puerto');
  await portName.fill('OUT');
  await portName.press('Enter');
  await page.keyboard.press('Escape');
  // Con el foco en el lienzo (no en el campo), Ctrl+A elige todo el circuito.
  await click(0, 20);
  await page.keyboard.press('Control+a');
  await page.getByRole('button', { name: 'Crear bloque con la selección' }).click();
  const dialog = page.getByRole('dialog', { name: 'Crear bloque con la selección' });
  await expect(dialog.getByText('IN, OUT')).toBeVisible();
  await dialog.getByLabel('Nombre del bloque').fill('Resistencia en serie');
  await dialog.getByRole('button', { name: 'Crear el bloque' }).click();
  await expect(dialog).toBeHidden();
  // Queda elegido para colocarlo.
  await click(0, 12);
  await expect(page.getByLabel('Referencia')).toHaveValue('X1');
  await expect(netlistText(page)).resolves.toContain('X1.R1');
  expect(problems).toEqual([]);
});
