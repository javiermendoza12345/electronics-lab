import { expect, test, type Page } from '@playwright/test';
import { newProject, nextFrames, watchConsole } from './helpers';

const tour = (page: Page) => page.getByRole('region', { name: 'Recorrido guiado' });

/** Clic en el centro de una marca del lienzo (las marcas no capturan el ratón). */
async function clickMark(page: Page, selector: string) {
  await nextFrames(page);
  const box = await page.getByTestId('tour-marks').locator(selector).first().boundingBox();
  if (!box) throw new Error(`sin marca ${selector}`);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

async function drawMarkedWire(page: Page) {
  await clickMark(page, '[data-tour-dot="1"] circle');
  // Con el cable empezado solo queda la marca del otro extremo.
  await expect(page.locator('[data-tour-dot="1"]')).toHaveCount(0);
  await clickMark(page, '[data-tour-dot="2"] circle');
}

test('quien empieza enciende su primer LED siguiendo el recorrido', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Empezar el recorrido' }).click();
  await expect(page.getByRole('textbox', { name: 'Nombre del proyecto' })).toHaveValue('Mi primer circuito');
  await expect(tour(page)).toContainText('Vas a encender tu primer LED');
  await tour(page).getByRole('button', { name: 'Siguiente' }).click();

  // La pieza está más abajo en la lista: el recorrido la acerca y la señala.
  const led = page.getByRole('button', { name: /^LED/ }).first();
  await expect(led).toBeInViewport();
  await expect(page.getByTestId('tour-ring')).toBeVisible();
  await led.click();
  await expect(page.getByTestId('tour-ring')).toHaveCount(0);
  // El LED se ancla por su ánodo: aunque se haga clic en el centro del hueco, encaja en él.
  await clickMark(page, 'rect');

  await expect(tour(page)).toContainText('Une el LED con cables');
  await drawMarkedWire(page);
  await expect(tour(page)).toContainText('Falta un cable');

  // A medias se puede dejar y seguir después donde estaba.
  await expect(page.getByRole('status').filter({ hasText: 'Guardado en este navegador' })).toBeVisible();
  await page.goto('/#/');
  await expect(page.getByText('Vas por el paso 3 de 7.')).toBeVisible();
  await page.reload();
  await page.getByRole('link', { name: 'Seguir el recorrido' }).click();
  await expect(tour(page)).toContainText('Falta un cable');
  await drawMarkedWire(page);

  await expect(tour(page)).toContainText('Ponlo en marcha');
  await page.getByRole('button', { name: 'Simular', exact: true }).click();
  await expect(tour(page)).toContainText('¡Encendido!', { timeout: 30_000 });
  await expect(tour(page)).toContainText(/9[.,]\d+ mA/);
  await tour(page).getByRole('button', { name: 'Siguiente' }).click();

  await clickMark(page, 'rect');
  const value = page.getByRole('textbox', { name: /^Resistencia/ });
  await value.fill('3.3k');
  await value.press('Enter');
  await expect(tour(page)).toContainText('Vuelve a simular');
  await page.getByRole('button', { name: 'Simular', exact: true }).click();
  await expect(tour(page)).toContainText('Ahora brilla menos', { timeout: 30_000 });
  await tour(page).getByRole('button', { name: 'Siguiente' }).click();

  await expect(tour(page)).toContainText('Si algo no funciona, pregunta');
  await tour(page).getByRole('button', { name: 'Siguiente' }).click();
  await tour(page).getByRole('link', { name: 'Ir a la Academia' }).click();
  await expect(page).toHaveURL(/#\/academia$/);
  await page.goto('/#/');
  await expect(page.getByRole('button', { name: 'Recorrido guiado' })).toBeVisible();
  await expect(page.getByText('Tienes el recorrido a medias')).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('«Hacerlo por mí» completa los pasos, también con poco ancho', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 900 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Empezar el recorrido' }).click();
  await tour(page).getByRole('button', { name: 'Siguiente' }).click();
  // En pantallas estrechas la lista de piezas empieza contraída: el recorrido la abre.
  await expect(page.getByLabel('Buscar componente')).toBeVisible();
  const solve = tour(page).getByRole('button', { name: 'Hacerlo por mí' });
  await solve.click();
  await expect(tour(page)).toContainText('Une el LED con cables');
  await solve.click();
  await expect(tour(page)).toContainText('Ponlo en marcha');
  await solve.click();
  await expect(tour(page)).toContainText('¡Encendido!', { timeout: 30_000 });
  await tour(page).getByRole('button', { name: 'Siguiente' }).click();
  await expect(page.getByLabel('Buscar componente')).toHaveCount(0);
  await solve.click();
  await expect(tour(page)).toContainText('Ahora brilla menos', { timeout: 30_000 });
  await tour(page).getByRole('button', { name: 'Salir del recorrido' }).click();
  await expect(tour(page)).toHaveCount(0);
});

test('el recorrido se puede rechazar, no estorba en otros proyectos y se repite cuando se quiera', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Ahora no' }).click();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Mis proyectos' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Recorrido guiado' })).toBeVisible();
  await expect(page.getByText('¿Es tu primera vez aquí?')).toHaveCount(0);

  await newProject(page, 'Otro');
  await expect(tour(page)).toHaveCount(0);
  await page.keyboard.press('Control+k');
  await page.keyboard.type('recorrido');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: 'Nombre del proyecto' })).toHaveValue('Mi primer circuito');
  await expect(tour(page)).toBeVisible();
  // Borrar una pieza que venía puesta no deja el recorrido atascado.
  await tour(page).getByRole('button', { name: 'Siguiente' }).click();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  await expect(tour(page)).toContainText('Falta una parte del circuito');
  await tour(page).getByRole('button', { name: 'Empezar con un circuito nuevo' }).click();
  await expect(tour(page)).toContainText('Vas a encender tu primer LED');
});
