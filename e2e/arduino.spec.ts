import { expect, test, type Page } from '@playwright/test';
import { newProject, nextFrames, watchConsole } from './helpers';

/**
 * Criterios de salida de la Fase 4 en un navegador real: un Arduino Uno con su programa
 * (avr8js en un Worker) co-simulado con el circuito, el monitor serie y los LED que se
 * iluminan según su corriente.
 */

const panel = (page: Page) => page.getByRole('region', { name: 'Simulación' });
const led = (page: Page, ref: string) => panel(page).locator(`[data-led="${ref}"]`);

async function realtimeMode(page: Page) {
  await panel(page).getByLabel('Análisis').selectOption('interactive');
}

async function loadExample(page: Page, board: string, example: string) {
  await panel(page).getByRole('tab', { name: `Programa ${board}` }).click();
  await panel(page).getByLabel('Ejemplo').selectOption({ label: example });
  await panel(page).getByRole('button', { name: 'Cargar', exact: true }).click();
  await expect(panel(page).getByTestId('program-status')).toHaveText(`Programa cargado: ejemplo «${example}».`);
}

async function start(page: Page) {
  await panel(page).getByRole('button', { name: 'Ejecutar' }).click();
  await expect(panel(page).getByRole('status')).toContainText(/En marcha · t = \d/, { timeout: 15_000 });
}

test('Arduino Uno: pulsador en D2 y LED en D13, pulsado desde el esquema', async ({ page }) => {
  const problems = watchConsole(page);
  const { at, click, place } = await newProject(page, 'Pulsador y LED');
  await place('Arduino Uno', -14, -4); // D13 (-12,-4) … D2 (10,-4); GND (-10,10)
  await place('Resistencia', -10, -10); // (-10,-10)–(-4,-10)
  await place('LED', 0, -10); // A (0,-10), K (6,-10)
  await place('Pulsador', 16, 2); // (16,2)–(22,2)
  await place('Tierra', 22, 14);
  await page.keyboard.press('Escape');

  await click(-12, -4); // D13 → R1.1
  await click(-12, -10);
  await click(-10, -10);
  await click(-4, -10); // R1.2 → D1.A
  await click(0, -10);
  await click(6, -10); // D1.K → tierra
  await click(26, -10);
  await click(26, 14);
  await click(22, 14);
  await click(10, -4); // D2 → SW1.1
  await click(10, -7);
  await click(16, -7);
  await click(16, 2);
  await click(22, 2); // SW1.2 → tierra
  await click(22, 14);
  await click(-10, 10); // GND de la placa → tierra
  await click(-10, 14);
  await click(22, 14);
  await expect(page.getByText('Sin problemas de conexión.')).toBeVisible();

  await realtimeMode(page);
  // Sin programa, al ejecutar se compila el código del editor (el sketch vacío) y arranca.
  await start(page);
  await panel(page).getByRole('tab', { name: 'Programa U1' }).click();
  await expect(panel(page).getByTestId('program-status')).toHaveText('Programa cargado: compilado del código.');

  await loadExample(page, 'U1', 'Pulsador y LED');
  // Escribir en el editor de código no debe disparar los atajos del esquema (Supr, Ctrl+Z…).
  await panel(page).getByTestId('code-editor').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' // prueba');
  await page.keyboard.press('Backspace');
  await expect(page.getByText('Sin problemas de conexión.')).toBeVisible();
  await expect(panel(page).getByRole('note')).toContainText('la placa sigue ejecutando el programa anterior');

  await start(page);
  await panel(page).getByRole('tab', { name: 'Lecturas' }).click();
  await expect(led(page, 'D1')).toHaveText('apagado');

  // Mantener pulsado el pulsador en el esquema: el programa enciende D13 y el LED.
  const button = at(19, 1.4);
  await page.mouse.move(button.x, button.y);
  await nextFrames(page);
  await page.mouse.down();
  await expect(led(page, 'D1')).toHaveText(/^encendido \d+ %$/, { timeout: 5_000 });
  await expect(panel(page).locator('[data-pin="U1.D13"]')).toHaveText('D13:ALTO');
  await page.screenshot({ path: 'test-results/arduino-led-encendido.png' });
  await page.mouse.up();
  await expect(led(page, 'D1')).toHaveText('apagado', { timeout: 5_000 });

  await panel(page).getByRole('tab', { name: 'Monitor serie U1' }).click();
  await expect(panel(page).getByTestId('serial-output')).toHaveText(/pulsado\s+suelto/);

  // Editar el circuito detiene la ejecución.
  await place('Resistencia', -26, 12);
  await page.keyboard.press('Escape');
  await expect(panel(page).getByRole('button', { name: 'Ejecutar' })).toBeVisible();
  expect(problems).toEqual([]);
});

test('Arduino Uno: monitor serie con el ejemplo de eco', async ({ page }) => {
  const problems = watchConsole(page);
  const { place } = await newProject(page, 'Eco serie');
  await place('Arduino Uno', -14, -6);
  await page.keyboard.press('Escape');
  await realtimeMode(page);
  await loadExample(page, 'U1', 'Eco serie');
  await start(page);
  await panel(page).getByRole('tab', { name: 'Monitor serie U1' }).click();
  const out = panel(page).getByTestId('serial-output');
  await expect(out).toContainText('Listo');
  await panel(page).getByLabel('Texto para enviar por el puerto serie').fill('hola, arduino');
  await page.keyboard.press('Enter');
  await expect(out).toContainText('HOLA, ARDUINO');
  await panel(page).getByRole('button', { name: 'Detener' }).click();
  await expect(panel(page).getByRole('button', { name: 'Ejecutar' })).toBeVisible();
  expect(problems).toEqual([]);
});

test('LED con resistencia: el punto de operación lo enciende según su corriente', async ({ page }) => {
  const problems = watchConsole(page);
  const { click, place } = await newProject(page, 'LED simple');
  await place('Fuente de tensión continua', -12, -4); // + (-12,-4), − (-12,2)
  await place('Resistencia', -6, -8); // (-6,-8)–(0,-8)
  await place('LED', 4, -8); // A (4,-8), K (10,-8)
  await place('Tierra', -12, 8);
  await page.keyboard.press('Escape');
  await click(-12, -4);
  await click(-12, -8);
  await click(-6, -8);
  await click(0, -8);
  await click(4, -8);
  await click(10, -8);
  await click(10, 8);
  await click(-12, 8);
  await click(-12, 2);
  await click(-12, 8);
  await expect(page.getByText('Sin problemas de conexión.')).toBeVisible();

  await panel(page).getByRole('button', { name: 'Simular' }).click();
  await expect(led(page, 'D1')).toHaveText(/^encendido \d+ %$/, { timeout: 30_000 });
  await page.screenshot({ path: 'test-results/led-punto-de-operacion.png' });
  expect(problems).toEqual([]);
});

test('Tiempo real: pausa, paso a paso y cámara lenta desde la barra de estado', async ({ page }) => {
  const problems = watchConsole(page);
  const { place } = await newProject(page, 'Pausa');
  await place('Arduino Uno', -14, -6);
  await page.keyboard.press('Escape');
  await realtimeMode(page);
  await loadExample(page, 'U1', 'Eco serie');
  const bar = page.getByRole('contentinfo', { name: 'Barra de estado' });
  await bar.getByLabel('Velocidad de la simulación').selectOption({ label: '0,1×' });
  await bar.getByRole('button', { name: 'Iniciar simulación' }).click();
  const status = panel(page).getByRole('status');
  await expect(status).toContainText(/En marcha · t = \d/, { timeout: 15_000 });

  await bar.getByRole('button', { name: 'Pausar simulación' }).click();
  await expect(status).toContainText('En pausa');
  await expect(bar.getByRole('button', { name: 'Reanudar simulación' })).toBeEnabled();
  await expect(bar.getByRole('button', { name: 'Pausar simulación' })).toBeDisabled();
  const time = async () => Number(/t = ([\d.]+) ms/.exec(await status.innerText())?.[1]);
  const t0 = await time();
  await page.waitForTimeout(700);
  expect(await time()).toBe(t0);

  await bar.getByLabel('Duración del paso').selectOption({ label: 'paso 10 ms' });
  await bar.getByRole('button', { name: 'Avanzar un paso' }).click();
  await expect.poll(time).toBeCloseTo(t0 + 10, 0);
  await expect(status).toContainText('En pausa');

  await bar.getByRole('button', { name: 'Reanudar simulación' }).click();
  await expect(status).toContainText('En marcha');
  await bar.getByRole('button', { name: 'Parar simulación' }).click();
  await expect(bar.getByRole('button', { name: 'Iniciar simulación' })).toBeEnabled();
  expect(problems).toEqual([]);
});
