import { expect, test } from '@playwright/test';
import { createExam, netLines, newProject, waitSaved, watchConsole } from './helpers';

const BLINK = {
  title: 'LED intermitente',
  explanation: 'El pin 8 enciende y apaga el LED cada segundo. La resistencia de 220 Ω deja pasar unos 14 mA.',
  analysis: 'interactive',
  parts: [
    { ref: 'U1', type: 'board.arduino-uno' },
    { ref: 'R1', type: 'passive.resistor', props: { resistance: 220 } },
    { ref: 'D1', type: 'semiconductor.led', props: { color: 'verde' } },
  ],
  nets: [
    { name: 'SALIDA', pins: ['U1.D8', 'R1.1'] },
    { name: 'LED', pins: ['R1.2', 'D1.A'] },
    { name: 'GND', pins: ['D1.K', 'U1.GND'] },
  ],
  programs: [{ board: 'U1', source: 'void setup() {\n  pinMode(8, OUTPUT);\n}\n\nvoid loop() {\n  digitalWrite(8, HIGH);\n  delay(1000);\n  digitalWrite(8, LOW);\n  delay(1000);\n}\n' }],
};

test('arma un circuito con la respuesta de un modelo: corrige, enseña y añade en un solo paso', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const problems = watchConsole(page);
  await newProject(page, 'Asistente');
  await page.getByRole('button', { name: 'Armar un circuito desde una descripción' }).click();
  const dialog = page.getByRole('dialog', { name: 'Armar un circuito desde una descripción' });
  const copy = dialog.getByRole('button', { name: 'Copiar instrucciones' });
  const add = dialog.getByRole('button', { name: 'Añadir al circuito' });
  await expect(copy).toBeDisabled();
  await dialog.getByLabel('1. Describe el circuito').fill('Un LED verde que parpadea cada segundo');
  await copy.click();
  await expect(dialog.getByRole('button', { name: 'Copiado' })).toBeVisible();
  const prompt = await page.evaluate(() => navigator.clipboard.readText());
  expect(prompt).toContain('Un LED verde que parpadea cada segundo');
  expect(prompt).toContain('- board.arduino-uno:');

  // Un tipo inventado: dice cuál es el correcto y no deja añadir nada.
  const answer = dialog.getByLabel('3. Pega aquí su respuesta');
  await answer.fill(JSON.stringify({ ...BLINK, parts: [BLINK.parts[0], BLINK.parts[1], { ref: 'D1', type: 'display.led' }] }));
  await expect(dialog.getByRole('alert')).toContainText('semiconductor.led');
  await expect(add).toBeDisabled();

  await answer.fill(`Aquí tienes:\n\`\`\`json\n${JSON.stringify(BLINK, null, 2)}\n\`\`\``);
  await expect(dialog.getByRole('img', { name: 'Vista previa del circuito' })).toBeVisible();
  await expect(dialog.getByRole('region', { name: 'Resultado' })).toContainText(BLINK.explanation);
  await add.click();
  await expect(dialog).toBeHidden();

  const nets = await netLines(page);
  expect(nets.some((n) => n.includes('U1.D8') && n.includes('R1.1'))).toBe(true);
  expect(nets.some((n) => n.includes('R1.2') && n.includes('D1.Ánodo'))).toBe(true);
  await page.getByRole('tab', { name: 'Programa' }).click();
  await expect(page.getByText('digitalWrite(8, HIGH);')).toBeVisible();
  await waitSaved(page);

  // Un solo paso para deshacerlo.
  await page.getByRole('button', { name: 'Deshacer (Ctrl+Z)' }).click();
  await expect(page.getByText('0 comp. · 0 cables')).toBeVisible();
  expect(problems).toEqual([]);
});

test('durante un examen sin ayudas el asistente no está disponible', async ({ page }) => {
  await page.goto(await createExam(page, '30'));
  await page.getByLabel('Tu nombre').fill('Ana');
  await page.getByRole('button', { name: 'Empezar el examen' }).click();
  await expect(page.getByTestId('exam-countdown')).toBeVisible();
  await newProject(page, 'Otro');
  await expect(page.getByRole('button', { name: 'El asistente está desactivado durante el examen' })).toBeDisabled();
});
