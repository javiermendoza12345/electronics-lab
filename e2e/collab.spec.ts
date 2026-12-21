import { expect, test, type Browser, type Page } from '@playwright/test';
import { createExam, netLines, newProject, waitSaved, watchConsole } from './helpers';

const counts = (page: Page) => page.getByText(/componentes ·/).filter({ visible: true });

/** Otra persona: un contexto aparte, con su propio almacenamiento. Conecta las dos páginas a mano. */
async function connect(host: Page, browser: Browser): Promise<Page> {
  await host.getByRole('button', { name: 'Compartir enlace' }).click();
  await host.getByRole('button', { name: /Editar a la vez/ }).click();
  await host.getByLabel('Tu nombre').fill('Ana');
  await host.getByRole('checkbox', { name: /fuera de mi red/ }).uncheck();
  await host.getByRole('button', { name: 'Crear invitación' }).click();
  const link = await host.getByLabel('Enlace de invitación').inputValue();

  const guest = await (await browser.newContext()).newPage();
  await guest.goto(link);
  await expect(guest.getByText('Ana te invita a editar a la vez')).toBeVisible();
  await guest.getByLabel('Tu nombre').fill('Luis');
  await guest.getByRole('checkbox', { name: /fuera de mi red/ }).uncheck();
  await guest.getByRole('button', { name: 'Unirme' }).click();
  const code = await guest.getByLabel('Código de respuesta').inputValue();

  // Un código equivocado se explica y se puede corregir.
  await host.getByLabel('Código de respuesta').fill(link);
  await host.getByRole('button', { name: 'Conectar' }).click();
  await expect(host.getByRole('alert')).toContainText('tu propia invitación');
  await host.getByLabel('Código de respuesta').fill(code);
  await host.getByRole('button', { name: 'Conectar' }).click();
  await expect(host.getByText('Estás editando a la vez con Luis.')).toBeVisible();
  await host.keyboard.press('Escape');
  await guest.waitForURL(/#\/proyecto\//);
  return guest;
}

test('dos personas editan el mismo circuito a la vez, sin servidor', async ({ page, browser }) => {
  const problems = watchConsole(page);
  const { click, place, at } = await newProject(page, 'A medias');
  await place('Resistencia', -6, 0);
  await page.keyboard.press('Escape');
  const guest = await connect(page, browser);
  const guestProblems = watchConsole(guest);

  await expect(guest.getByRole('textbox', { name: 'Nombre del proyecto' })).toHaveValue('A medias');
  await expect(guest.getByRole('button', { name: 'En vivo con Ana' })).toBeVisible();
  await expect(counts(guest)).toContainText('1 componentes');

  // Quien se unió coloca una pieza y aparece en el otro lado; y al revés, con un cable.
  await guest.getByRole('button', { name: /^Condensador/ }).first().click();
  const box = await guest.getByTestId('circuit-canvas').boundingBox();
  if (!box) throw new Error('sin lienzo');
  await guest.mouse.click(box.x + box.width / 2 + 200, box.y + box.height / 2);
  await guest.keyboard.press('Escape');
  await expect(counts(page)).toContainText('2 componentes');
  await place('Tierra', -10, 8);
  await page.keyboard.press('Escape');
  await expect(counts(guest)).toContainText('3 componentes');
  expect(await netLines(guest)).toEqual(await netLines(page));

  // El cursor de la otra persona se ve con su nombre.
  const p = at(2, 6);
  await page.mouse.move(p.x, p.y);
  await page.mouse.move(p.x + 5, p.y);
  await expect(guest.getByTestId('peer-overlay')).toContainText('Ana');

  // Deshacer en un lado no toca lo que puso el otro.
  await click(8, 12);
  await page.keyboard.press('Control+z');
  await expect(counts(page)).toContainText('2 componentes');
  await expect(counts(guest)).toContainText('2 componentes');
  await page.keyboard.press('Control+z');
  await expect(counts(page)).toContainText('1 componentes');
  await expect(guest.getByRole('region', { name: 'Netlist' })).toContainText('C1');

  // Al terminar, cada uno conserva su copia y sigue por su cuenta.
  await waitSaved(guest);
  await page.getByRole('button', { name: 'En vivo con Luis' }).click();
  await page.getByRole('button', { name: 'Terminar sesión' }).click();
  await expect(guest.getByText('Ana terminó la sesión.')).toBeVisible();
  await guest.reload();
  await expect(counts(guest)).toContainText('1 componentes');
  expect(problems).toEqual([]);
  expect(guestProblems).toEqual([]);
});

test('una invitación dañada se explica', async ({ page }) => {
  await page.goto('/#/colaborar/abcdef');
  await expect(page.getByRole('alert')).toContainText('incompleto o dañado');
});

test('un examen sin ayudas corta la edición a la vez y no deja empezar otra', async ({ page, browser }) => {
  await newProject(page, 'Práctica');
  const guest = await connect(page, browser);
  await expect(guest.getByRole('button', { name: 'En vivo con Ana' })).toBeVisible();

  // El examen empieza en otra pestaña del mismo navegador.
  const tab = await page.context().newPage();
  await tab.goto(await createExam(tab, '30'));
  await tab.getByLabel('Tu nombre').fill('Ana');
  await tab.getByRole('button', { name: 'Empezar el examen' }).click();
  await expect(guest.getByText('Ana terminó la sesión.')).toBeVisible();

  // Tampoco puede invitar desde el proyecto del examen, ni aceptar una invitación.
  const blocked = 'No se puede editar con otra persona durante un examen sin ayudas.';
  await tab.getByRole('button', { name: 'Abrir en el simulador' }).click();
  await tab.getByRole('button', { name: 'Compartir enlace' }).click();
  await tab.getByRole('button', { name: /Editar a la vez/ }).click();
  await expect(tab.getByText(blocked)).toBeVisible();
  await expect(tab.getByRole('button', { name: 'Crear invitación' })).toHaveCount(0);
  await tab.goto('/#/colaborar/loquesea');
  await expect(tab.getByRole('alert')).toContainText(blocked);
});
