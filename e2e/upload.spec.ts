import { expect, test, type Page } from '@playwright/test';
import { newProject, watchConsole } from './helpers';

/**
 * Subir el programa a un Arduino real con la Web Serial API. El puerto es falso: imita al
 * cargador optiboot de un Uno (STK500 v1) y guarda lo que se escribe en su flash.
 */
function fakeOptiboot() {
  const flash = new Uint8Array(32768).fill(0xff);
  let input: number[] = [];
  let address = 0;
  let booted = false;
  let push: ((b: Uint8Array) => void) | null = null;
  const reply = (...body: number[]) => push?.(Uint8Array.from([0x14, ...body, 0x10]));
  const process = () => {
    for (;;) {
      const cmd = input[0];
      if (cmd === undefined) return;
      const need = cmd === 0x55 ? 4 : cmd === 0x64 ? 5 + (((input[1] ?? 0) << 8) | (input[2] ?? 0)) : cmd === 0x74 ? 5 : 2;
      if (input.length < need) return;
      const c = input.splice(0, need);
      if (cmd === 0x75) reply(0x1e, 0x95, 0x0f);
      else if (cmd === 0x55) {
        address = ((c[1] ?? 0) | ((c[2] ?? 0) << 8)) * 2;
        reply();
      } else if (cmd === 0x64) {
        flash.set(c.slice(4, -1), address);
        reply();
      } else if (cmd === 0x74) reply(...flash.subarray(address, address + (((c[1] ?? 0) << 8) | (c[2] ?? 0))));
      else reply();
    }
  };
  const port = {
    readable: null as ReadableStream<Uint8Array> | null,
    writable: null as WritableStream<Uint8Array> | null,
    async open() {
      booted = false;
      input = [];
      this.readable = new ReadableStream<Uint8Array>({
        start(controller) {
          push = (b) => controller.enqueue(b);
        },
        cancel() {
          push = null;
        },
      });
      this.writable = new WritableStream<Uint8Array>({
        write(chunk) {
          if (!booted) return;
          input.push(...chunk);
          process();
        },
      });
    },
    async close() {},
    async setSignals(s: { dataTerminalReady?: boolean }) {
      if (s.dataTerminalReady) booted = true;
    },
  };
  (window as unknown as { __flash: Uint8Array }).__flash = flash;
  Object.defineProperty(navigator, 'serial', { value: { requestPort: async () => port } });
}

const panel = (page: Page) => page.getByRole('region', { name: 'Simulación' });

test('el ejemplo de parpadeo se sube a un Arduino Uno por USB y se verifica', async ({ page }) => {
  const problems = watchConsole(page);
  await page.addInitScript(fakeOptiboot);
  const { place } = await newProject(page, 'Placa real');
  await place('Arduino Uno', -14, -4);
  await page.keyboard.press('Escape');
  await panel(page).getByLabel('Análisis').selectOption('interactive');
  await panel(page).getByRole('tab', { name: 'Programa U1' }).click();
  await panel(page).getByLabel('Ejemplo').selectOption({ label: 'Parpadeo' });
  await panel(page).getByRole('button', { name: 'Cargar', exact: true }).click();

  const usb = panel(page).getByRole('region', { name: 'Placa real por USB' });
  await usb.getByRole('button', { name: 'Subir a la placa por USB' }).click();
  await expect(usb.getByText(/Programa subido a la placa real/)).toBeVisible({ timeout: 20_000 });
  // La flash del Uno falso empieza por la tabla de vectores de avr-gcc: un JMP (0x0C 0x94).
  const head = await page.evaluate(() => [...(window as unknown as { __flash: Uint8Array }).__flash.subarray(0, 2)]);
  expect(head).toEqual([0x0c, 0x94]);
  expect(problems).toEqual([]);
});
