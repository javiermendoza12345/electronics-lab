import { expect, test, type Page } from '@playwright/test';
import { newProject, watchConsole } from './helpers';

/**
 * Placas nuevas (MicroPython en un Worker), depurador paso a paso y analizador lógico, contra
 * la build de producción y con la CSP estricta.
 */

const panel = (page: Page) => page.getByRole('region', { name: 'Simulación' });
const variable = (page: Page, name: string) => panel(page).locator(`[data-variable="${name}"]`);

async function board(page: Page, name: string, example?: string) {
  const { place } = await newProject(page, name);
  await place(name, -14, -6);
  await page.keyboard.press('Escape');
  await panel(page).getByLabel('Análisis').selectOption('interactive');
  await panel(page).getByRole('tab', { name: 'Programa U1' }).click();
  if (example === undefined) return;
  await panel(page).getByLabel('Ejemplo').selectOption({ label: example });
  await panel(page).getByRole('button', { name: 'Cargar', exact: true }).click();
}

async function paste(page: Page, code: string) {
  await panel(page).getByTestId('code-editor').click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.getByTestId('code-editor').evaluate((host, text) => {
    const data = new DataTransfer();
    data.setData('text/plain', text);
    host.shadowRoot?.querySelector('.cm-content')?.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, code);
}

/** Pone o quita un punto de parada en una línea, con un clic en el margen. */
async function toggleBreakpoint(page: Page, line: number) {
  const row = page.getByTestId('code-editor').locator('.cm-lineNumbers .cm-gutterElement').filter({ hasText: new RegExp(`^${line}$`) });
  const box = await row.boundingBox();
  const margin = await page.getByTestId('code-editor').locator('.elab-breakpoints').boundingBox();
  if (!box || !margin) throw new Error(`sin línea ${line}`);
  await page.mouse.click(margin.x + margin.width / 2, box.y + box.height / 2);
}

const COUNTER = `int total = 0;

int doble(int n) {
  int r = n * 2;
  return r;
}

void setup() {
  Serial.begin(9600);
}

void loop() {
  total = total + 1;
  int d = doble(total);
  Serial.println(d);
  delay(5);
}
`;

test('Pico: MicroPython enciende el LED de la placa y escribe en la consola', async ({ page }) => {
  const problems = watchConsole(page);
  await board(page, 'Raspberry Pi Pico');
  await paste(page, 'from machine import Pin\nimport sys\nled = Pin("LED", Pin.OUT)\nled.on()\nprint("hola desde", sys.platform)\n');
  await panel(page).getByRole('button', { name: 'Ejecutar' }).click();
  await panel(page).getByRole('tab', { name: 'Monitor serie U1' }).click();
  await expect(panel(page).getByTestId('serial-output')).toContainText('hola desde rp2', { timeout: 20_000 });
  expect(problems).toEqual([]);
});

test('ESP32: un error de Python se lee en la consola con su línea', async ({ page }) => {
  await board(page, 'ESP32 DevKit V1');
  await paste(page, 'x = 1\nprint(x / 0)\n');
  await panel(page).getByRole('button', { name: 'Ejecutar' }).click();
  await panel(page).getByRole('tab', { name: 'Monitor serie U1' }).click();
  await expect(panel(page).getByTestId('serial-output')).toContainText(/line 2[\s\S]*ZeroDivisionError/, { timeout: 20_000 });
});

test('depurador del Uno: punto de parada, entrar en una función, salir y ver las variables', async ({ page }) => {
  const problems = watchConsole(page);
  await board(page, 'Arduino Uno');
  await paste(page, COUNTER);
  await toggleBreakpoint(page, 14);
  await panel(page).getByRole('button', { name: 'Depurar' }).click();
  const state = panel(page).getByTestId('debug-state');
  await expect(state).toContainText('Detenido en la línea 14', { timeout: 60_000 });
  await expect(variable(page, 'total')).toHaveText('1');

  await panel(page).getByRole('button', { name: 'Entrar' }).click();
  await expect(state).toContainText('Detenido en la línea 4');
  await expect(variable(page, 'n')).toHaveText('1');
  await panel(page).getByRole('button', { name: 'Línea siguiente' }).click();
  await expect(state).toContainText('Detenido en la línea 5');
  await expect(variable(page, 'r')).toHaveText('2');
  await expect(panel(page).getByTestId('debug-panel').getByRole('listitem')).toContainText(['doble · línea 5', 'loop · línea 14']);
  await panel(page).getByRole('button', { name: 'Salir' }).click();
  await expect(state).toContainText(/Detenido en la línea 1[45]/);

  await panel(page).getByRole('button', { name: 'Continuar' }).click();
  await expect(variable(page, 'total')).toHaveText('2');
  await toggleBreakpoint(page, 14); // Quitarlo deja correr el programa.
  await panel(page).getByRole('button', { name: 'Continuar' }).click();
  await expect(state).toContainText('En marcha');
  await panel(page).getByRole('button', { name: 'Terminar' }).click();
  await expect(panel(page).getByRole('button', { name: 'Depurar' })).toBeEnabled();
  expect(problems).toEqual([]);
});

test('depurador de MicroPython: se detiene en la línea y enseña las variables', async ({ page }) => {
  await board(page, 'Raspberry Pi Pico');
  await paste(page, 'import time\nn = 0\nwhile True:\n    n += 1\n    time.sleep_ms(10)\n');
  await toggleBreakpoint(page, 5);
  await panel(page).getByRole('button', { name: 'Depurar' }).click();
  await expect(panel(page).getByTestId('debug-state')).toContainText('Detenido en la línea 5', { timeout: 20_000 });
  await expect(variable(page, 'n')).toHaveText('1');
  await panel(page).getByRole('button', { name: 'Continuar' }).click();
  await expect(variable(page, 'n')).toHaveText('2');
});

test('analizador lógico: decodifica el puerto serie del Uno y exporta la captura', async ({ page }) => {
  const problems = watchConsole(page);
  await board(page, 'Arduino Uno');
  await paste(page, 'void setup() { Serial.begin(9600); }\nvoid loop() { Serial.print("Hola"); delay(8); }\n');
  await panel(page).getByRole('tab', { name: 'Analizador lógico U1' }).click();
  await panel(page).getByLabel('Decodificar').selectOption('uart');
  await panel(page).getByRole('button', { name: 'Ejecutar' }).click();
  await expect(panel(page).getByTestId('logic-decoded')).toContainText('Hola', { timeout: 60_000 });
  await panel(page).getByRole('button', { name: 'Parar vista' }).click();
  await expect(panel(page).getByTestId('logic-status')).toHaveText('Vista parada');
  const download = page.waitForEvent('download');
  await panel(page).getByRole('button', { name: 'VCD' }).click();
  expect((await download).suggestedFilename()).toBe('U1-logica.vcd');
  expect(problems).toEqual([]);
});
