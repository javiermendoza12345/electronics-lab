import { expect, test, type Page } from '@playwright/test';
import { newProject, watchConsole } from './helpers';

/**
 * Compilar Arduino en el navegador: avr-gcc en WebAssembly dentro de un Worker, con la CSP
 * estricta de producción. Los errores se explican y se marcan; el programa compilado corre.
 */

const panel = (page: Page) => page.getByRole('region', { name: 'Simulación' });

async function setCode(page: Page, code: string) {
  await panel(page).getByTestId('code-editor').click();
  await page.keyboard.press('ControlOrMeta+a');
  // Como pegar con Ctrl+V: CodeMirror inserta el texto él mismo (sin cerrar llaves solo).
  // keyboard.insertText no sirve: Chrome inserta el texto con un estilo en línea que la CSP bloquea.
  await page.getByTestId('code-editor').evaluate((host, text) => {
    const content = host.shadowRoot?.querySelector('.cm-content');
    const data = new DataTransfer();
    data.setData('text/plain', text);
    content?.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, code);
}

test('escribir un sketch, ver sus errores, corregirlo y ejecutarlo', async ({ page }) => {
  const problems = watchConsole(page);
  const { place } = await newProject(page, 'Compilar en el navegador');
  await place('Arduino Uno', -14, -6);
  await page.keyboard.press('Escape');
  await panel(page).getByLabel('Análisis').selectOption('interactive');
  await panel(page).getByRole('tab', { name: 'Programa U1' }).click();

  await setCode(page, 'void setup() {\n  Serial.begin(9600)\n}\n\nvoid loop() {}\n');
  await panel(page).getByRole('button', { name: 'Compilar', exact: true }).click();
  const errors = panel(page).getByTestId('compile-errors');
  await expect(errors).toContainText('Línea 3', { timeout: 60_000 });
  await expect(errors).toContainText('punto y coma');

  // Una función definida más abajo se puede llamar (el IDE añade los prototipos).
  await setCode(page, 'void setup() {\n  Serial.begin(9600);\n  saludar();\n}\n\nvoid loop() {}\n\nvoid saludar() {\n  Serial.println("Hola desde el navegador");\n}\n');
  // «Ejecutar» compila el código nuevo antes de arrancar.
  await panel(page).getByRole('button', { name: 'Ejecutar' }).click();
  await expect(panel(page).getByRole('status')).toContainText(/En marcha · t = \d/, { timeout: 60_000 });
  await panel(page).getByRole('tab', { name: 'Monitor serie U1' }).click();
  await expect(panel(page).getByTestId('serial-output')).toContainText('Hola desde el navegador');
  await panel(page).getByRole('button', { name: 'Detener' }).click();

  await panel(page).getByRole('tab', { name: 'Programa U1' }).click();
  await expect(panel(page).getByTestId('program-status')).toHaveText('Programa cargado: compilado del código.');
  await expect(panel(page).getByTestId('compile-result')).toContainText(/Usa [\d.]+ bytes \(\d+ %\) de la flash/);
  expect(problems).toEqual([]);
});

test('tras compilar una vez, el compilador funciona sin conexión', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/');
  await expect(page.getByText('Disponible sin conexión')).toBeVisible({ timeout: 30_000 });
  const board = async (name: string) => {
    const { place } = await newProject(page, name);
    await place('Arduino Uno', -14, -6);
    await page.keyboard.press('Escape');
    await panel(page).getByLabel('Análisis').selectOption('interactive');
    await panel(page).getByRole('tab', { name: 'Programa U1' }).click();
  };
  await board('Con red');
  await panel(page).getByRole('button', { name: 'Compilar', exact: true }).click();
  await expect(panel(page).getByTestId('compile-result')).toBeVisible({ timeout: 60_000 });

  await page.context().setOffline(true);
  await page.reload();
  await board('Sin red');
  await setCode(page, '#include <Servo.h>\nServo s;\nvoid setup() { s.attach(9); }\nvoid loop() { s.write(90); }\n');
  await panel(page).getByRole('button', { name: 'Compilar', exact: true }).click();
  await expect(panel(page).getByTestId('compile-result')).toContainText('bibliotecas: Servo', { timeout: 60_000 });
  await page.context().setOffline(false);
  expect(problems).toEqual([]);
});
