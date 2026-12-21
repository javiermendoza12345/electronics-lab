import { expect, test, type Page } from '@playwright/test';
import { newProject, watchConsole } from './helpers';

/** El tutor del editor y el modo examen del profesor, de punta a punta. */

const tutorButton = (page: Page) => page.getByRole('contentinfo', { name: 'Barra de estado' }).getByRole('button', { name: '¿Por qué no funciona?' });
const finding = (page: Page, id: string) => page.locator(`[data-finding="${id}"]`);

test('el tutor dice qué falta y la tarjeta desaparece al corregirlo', async ({ page }) => {
  const problems = watchConsole(page);
  const { place } = await newProject(page, 'Tutor');
  await tutorButton(page).click();
  const tutor = page.getByRole('dialog', { name: 'Tutor' });
  await expect(tutor).toContainText('El circuito está vacío.');

  await place('LED', -10, 0);
  await expect(finding(page, 'empty')).toHaveCount(0);
  await expect(finding(page, 'no-source')).toBeVisible();
  await expect(finding(page, 'no-ground')).toBeVisible();
  await place('Fuente de tensión continua', -16, 0);
  await expect(finding(page, 'no-source')).toHaveCount(0);

  await tutor.getByLabel('Preguntar por').selectOption({ label: 'D1 · LED' });
  await expect(tutor).toContainText('D1 está suelto');
  await tutor.getByRole('button', { name: 'Señalar en el lienzo' }).first().click();
  await expect(page.getByLabel('Referencia')).toHaveValue('D1');
  await tutor.getByRole('button', { name: 'Cerrar el tutor' }).click();
  await expect(tutor).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('el tutor ve que el programa usa un pin y el LED está en otro', async ({ page }) => {
  await page.goto('/#/retos/led-en-el-pin-9');
  await page.getByRole('button', { name: 'Empezar el reto' }).click();
  await tutorButton(page).click();
  const tutor = page.getByRole('dialog', { name: 'Tutor' });
  await expect(tutor).toContainText('Hay algo conectado a D9, pero el programa no usa ese pin.');
});

/** El profesor crea un examen de `minutes` minutos con el reto del divisor y devuelve su enlace. */
async function createExam(page: Page, minutes: string): Promise<string> {
  await page.goto('/#/profesor');
  await page.getByLabel('Proyecto', { exact: true }).selectOption('challenge:divisor-3v3');
  await page.getByLabel('Es un examen con tiempo límite').check();
  await page.getByLabel('Duración (minutos)').fill(minutes);
  await page.getByRole('button', { name: 'Crear enlace de la tarea' }).click();
  return page.getByLabel('Enlace de la tarea').inputValue();
}

test('examen: empieza el reloj, el tutor se desactiva y el profesor ve el tiempo empleado', async ({ page }) => {
  const problems = watchConsole(page);
  const link = await createExam(page, '30');
  await page.goto(link);
  await expect(page.getByRole('heading', { name: 'Antes de empezar' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Abrir en el simulador' })).toHaveCount(0);
  await page.getByLabel('Tu nombre').fill('Ana');
  await page.getByRole('button', { name: 'Empezar el examen' }).click();
  await expect(page.getByTestId('exam-countdown')).toHaveText(/^(30:00|29:5\d)$/);
  await expect(page.getByRole('button', { name: 'Comprobar mi copia' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Abrir en el simulador' }).click();
  await expect(page).toHaveURL(/#\/proyecto\//);
  await expect(page.getByTestId('exam-countdown')).toBeVisible();
  await expect(tutorButton(page)).toBeDisabled();

  // Recargar no reinicia el examen.
  await page.reload();
  await page.getByTestId('exam-countdown').click();
  await page.getByRole('button', { name: 'Terminar y entregar' }).click();
  await page.getByRole('button', { name: 'Sí, entregar' }).click();
  await expect(page.getByRole('heading', { name: 'Examen terminado' })).toBeVisible();
  await expect(page.getByTestId('exam-countdown')).toHaveCount(0);

  await page.goto(await page.getByLabel('Enlace de entrega').inputValue());
  await expect(page.getByText('Entrega de Ana')).toBeVisible();
  await expect(page.getByTestId('exam-time')).toContainText('de 30:00 minutos');
  await expect(page.getByTestId('submission-score')).toContainText('0 / 1', { timeout: 30_000 });
  expect(problems).toEqual([]);
});

test('examen: al acabarse el tiempo se cierra solo, aunque el alumno esté en el editor', async ({ page }) => {
  await page.clock.install();
  const link = await createExam(page, '5');
  await page.goto(link);
  await page.getByLabel('Tu nombre').fill('Luis');
  await page.getByRole('button', { name: 'Empezar el examen' }).click();
  await page.getByRole('button', { name: 'Abrir en el simulador' }).click();
  await expect(page).toHaveURL(/#\/proyecto\//);
  await expect(page.getByTestId('exam-countdown')).toBeVisible();
  await page.clock.fastForward('05:01');
  await page.clock.runFor(2_000);
  await expect(page.getByRole('heading', { name: 'Se acabó el tiempo' })).toBeVisible();
  await page.goto(await page.getByLabel('Enlace de entrega').inputValue());
  await expect(page.getByTestId('exam-time')).toContainText('Se cerró al acabarse el tiempo.');
});
