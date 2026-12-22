import { expect, test, type Page } from '@playwright/test';
import { newProject, watchConsole } from './helpers';

/** WiFi simulado del ESP32: página web de la placa, MQTT y corte de la red, con la CSP estricta. */

const panel = (page: Page) => page.getByRole('region', { name: 'Simulación' });

async function runExample(page: Page, example: string) {
  const { place } = await newProject(page, 'WiFi');
  await place('ESP32 DevKit V1', -14, -6);
  await page.keyboard.press('Escape');
  await panel(page).getByLabel('Análisis').selectOption('interactive');
  await panel(page).getByRole('tab', { name: 'Programa U1' }).click();
  await panel(page).getByLabel('Ejemplo').selectOption({ label: example });
  await panel(page).getByRole('button', { name: 'Cargar', exact: true }).click();
  await panel(page).getByRole('button', { name: 'Ejecutar' }).click();
  await panel(page).getByRole('tab', { name: 'WiFi', exact: true }).click();
  await expect(panel(page).locator('[data-wifi="U1"]')).toContainText('conectada, 192.168.1.50', { timeout: 20_000 });
}

test('abre la página del ESP32 y enciende su LED con un enlace', async ({ page }) => {
  const problems = watchConsole(page);
  await runExample(page, 'WiFi: página web');
  await expect(panel(page).locator('[data-wifi="U1"]')).toContainText('escucha en el puerto 80');
  await panel(page).getByRole('button', { name: 'Abrir' }).click();
  const web = panel(page).getByTestId('web-page');
  await expect(web).toContainText('El LED está apagado');
  await web.getByRole('link', { name: 'Encender' }).click();
  await expect(web).toContainText('El LED está encendido');
  // Los estilos de la página se aplican sin romper la CSP.
  await expect(web.getByRole('link', { name: 'Encender' })).toHaveCSS('background-color', 'rgb(22, 163, 74)');
  await expect(panel(page).getByLabel('Dirección')).toHaveValue('http://192.168.1.50/encender');
  await panel(page).getByRole('tab', { name: 'Lecturas' }).click();
  await expect(panel(page).locator('[data-pin="U1.IO2"]')).toContainText('ALTO');
  expect(problems).toEqual([]);
});

test('MQTT: llegan las medidas, obedece una orden y se reconecta al volver el router', async ({ page }) => {
  await runExample(page, 'WiFi: MQTT');
  const messages = panel(page).getByTestId('mqtt-messages');
  await expect(messages).toContainText('casa/voltios 0.00', { timeout: 15_000 });
  await panel(page).getByRole('button', { name: 'Publicar' }).click();
  await expect(messages).toContainText('casa/led on');
  await panel(page).getByRole('tab', { name: 'Monitor serie U1' }).click();
  await expect(panel(page).getByTestId('serial-output')).toContainText('casa/led -> on');
  await panel(page).getByRole('tab', { name: 'WiFi', exact: true }).click();
  await panel(page).getByLabel('Router encendido').click();
  await expect(panel(page).getByTestId('wifi-events')).toContainText('perdió la red «Laboratorio»');
  await expect(messages).toContainText('casa/estado desconectado');
  await panel(page).getByLabel('Router encendido').click();
  await expect(panel(page).locator('[data-wifi="U1"]')).toContainText('conectada, 192.168.1.50', { timeout: 15_000 });
  await expect(messages).toContainText(/casa\/estado desconectado[\s\S]*casa\/estado conectado[\s\S]*casa\/voltios/, { timeout: 15_000 });
});

test('una página ajena no ejecuta código ni se sale de su recuadro', async ({ page }) => {
  const problems = watchConsole(page);
  await runExample(page, 'WiFi: página web');
  // Se sustituye la página del ejemplo por una hostil.
  await panel(page).getByRole('button', { name: 'Detener' }).click();
  await panel(page).getByRole('tab', { name: 'Programa U1' }).click();
  await panel(page).getByTestId('code-editor').click();
  await page.keyboard.press('ControlOrMeta+a');
  const code = `import network, socket
w = network.WLAN(network.STA_IF)
w.active(True)
w.connect("Laboratorio", "electronica")
s = socket.socket()
s.bind(("", 80))
s.listen(1)
while True:
    c, a = s.accept()
    c.recv(1000)
    c.send("""HTTP/1.0 200 OK\\nContent-Type: text/html\\n\\n<title>x</title><style>:host, #tapa { position: fixed !important; inset: 0; z-index: 9999; } :root { color: rgb(1, 2, 3) }</style>
<script>window.pwned = 1</script><img src=x onerror="window.pwned = 1"><p id=tapa onclick="window.pwned = 1" style="color: rgb(4, 5, 6)">tapa</p>
<iframe src="https://example.com"></iframe><form action="/buscar"><input name="q" value="r"><button name="b" value="1">Ir</button></form>""")
    c.close()
`;
  await page.getByTestId('code-editor').evaluate((host, text) => {
    const data = new DataTransfer();
    data.setData('text/plain', text);
    host.shadowRoot?.querySelector('.cm-content')?.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, code);
  await panel(page).getByRole('button', { name: 'Ejecutar' }).click();
  await panel(page).getByRole('tab', { name: 'WiFi', exact: true }).click();
  await expect(panel(page).locator('[data-wifi="U1"]')).toContainText('conectada', { timeout: 20_000 });
  await panel(page).getByRole('button', { name: 'Abrir' }).click();
  const web = panel(page).getByTestId('web-page');
  await expect(web.locator('#tapa')).toHaveCSS('color', 'rgb(4, 5, 6)');
  await expect(panel(page).getByText('La página trae JavaScript')).toBeVisible();
  await expect(web.locator('script, iframe')).toHaveCount(0);
  // El recuadro la contiene: los mandos de fuera siguen al alcance del ratón.
  await panel(page).getByRole('button', { name: 'Recargar' }).click();
  await web.getByRole('button', { name: 'Ir' }).click({ force: true });
  await web.locator('input').press('Enter');
  await expect(panel(page).getByLabel('Dirección')).toHaveValue(/buscar\?q=r/);
  expect(await page.evaluate(() => (window as unknown as { pwned?: number }).pwned)).toBeUndefined();
  expect(problems).toEqual([]);
});
