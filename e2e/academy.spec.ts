import { expect, test, type Page } from '@playwright/test';
import { watchConsole } from './helpers';

/**
 * Criterio de salida de la Fase 7 en un navegador real: cada tutorial se abre en el
 * simulador desde su lección, y los ejercicios se corrigen con los motores en un Worker.
 */

/** Cambia la resistencia de un componente en el proyecto guardado en IndexedDB. */
async function setResistance(page: Page, projectId: string, componentId: string, ohms: number): Promise<void> {
  await page.evaluate(
    ({ projectId, componentId, ohms }) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('electronics-lab');
        open.onerror = () => reject(new Error('IndexedDB'));
        open.onsuccess = () => {
          const tx = open.result.transaction('projects', 'readwrite');
          const store = tx.objectStore('projects');
          const get = store.get(projectId);
          get.onsuccess = () => {
            const row = get.result as { project: { circuit: { components: { id: string; props: Record<string, unknown> }[] } } };
            const c = row.project.circuit.components.find((x) => x.id === componentId);
            if (c) c.props['resistance'] = ohms;
            store.put(row);
          };
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(new Error('IndexedDB'));
        };
      }),
    { projectId, componentId, ohms },
  );
}

async function tutorialLinks(page: Page): Promise<string[]> {
  await page.goto('/#/academia');
  const links = page.locator('[data-tutorial]');
  await expect(links.first()).toBeVisible();
  return links.evaluateAll((els) => els.map((e) => e.getAttribute('data-tutorial') ?? ''));
}

test('cada tutorial abre su proyecto en el simulador', async ({ page }) => {
  test.setTimeout(240_000);
  const problems = watchConsole(page);
  const ids = await tutorialLinks(page);
  expect(ids.length).toBeGreaterThanOrEqual(21);
  for (const id of ids) {
    await page.goto(`/#/academia/${id}`);
    await expect(page.locator('#tutorial-title')).toBeVisible();
    await page.getByRole('button', { name: 'Abrir en el simulador' }).click();
    await expect(page).toHaveURL(/#\/proyecto\//);
    const plc = page.getByRole('tab', { name: 'Ladder (LD)' });
    // Los proyectos anteriores siguen abiertos en pestañas ocultas: solo cuenta el visible.
    const circuit = page.getByText(/^[1-9]\d* componentes · [1-9]\d* cables/).filter({ visible: true });
    await expect(plc.or(circuit), `el tutorial ${id} no abrió su proyecto`).toBeVisible({ timeout: 15_000 });
  }
  expect(problems).toEqual([]);
});

test('un ejercicio se corrige con el simulador y la evaluación se puntúa', async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto('/#/academia/ley-de-ohm');
  const exercise = page.locator('[data-exercise="diez-miliamperios"]');

  // Sin copia de trabajo no hay nada que corregir.
  await exercise.getByRole('button', { name: 'Comprobar mi proyecto' }).click();
  await expect(exercise).toContainText('Todavía no tienes una copia');

  // Abre la copia, cambia R1 a 1,2 kΩ en el editor y vuelve a corregir.
  await page.getByRole('button', { name: 'Abrir en el simulador' }).click();
  await expect(page.getByText(/componentes ·/)).toBeVisible();
  await page.goBack();
  await exercise.getByRole('button', { name: 'Comprobar mi proyecto' }).click();
  await expect(exercise.locator('[data-ok="false"]')).toContainText('AM1 marca 2.55 mA');

  // El cambio de R1 se escribe directamente en la copia guardada (editar propiedades en el
  // editor ya lo cubren las pruebas de la Fase 2); aquí interesa la corrección.
  await page.getByRole('button', { name: 'Abrir en el simulador' }).click();
  await expect(page.getByText(/componentes ·/)).toBeVisible();
  const projectId = new URL(page.url()).hash.split('/').at(-1) ?? '';
  await page.goBack();
  await setResistance(page, projectId, 'r1', 1200);
  await exercise.getByRole('button', { name: 'Comprobar mi proyecto' }).click();
  await expect(exercise.locator('[data-ok="true"]')).toContainText('Circulan 10 mA');
  await expect(exercise.getByTestId('exercise-done')).toBeVisible();

  // Evaluación: tres respuestas correctas.
  await page.getByRole('radio', { name: '5 mA' }).check();
  await page.getByRole('radio', { name: '2 kΩ' }).check();
  await page.getByRole('radio', { name: 'se divide entre tres' }).check();
  await page.getByRole('button', { name: 'Corregir evaluación' }).click();
  await expect(page.getByTestId('quiz-grade')).toHaveText('3 de 3 correctas: aprobada');
  expect(problems).toEqual([]);
});
