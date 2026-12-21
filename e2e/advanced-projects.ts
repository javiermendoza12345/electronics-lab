import type { Page } from '@playwright/test';
import { radioAm } from '../content/tutorials/avanzado/11-radio-am';
import { CircuitBuilder, tutorialProject, withProps } from '../packages/academy/src/builder';
import { createProjectFile, serializeProjectFile } from '../packages/schema/src/project-file';
import type { Project } from '../packages/schema/src/v1';

/** Proyectos de las pruebas de barrido, Monte Carlo, temperatura y emisoras. */

/** Filtro RC de 1 kΩ y 100 nF (corte en 1,59 kHz) con un voltímetro a la salida. */
export const rcFilter: Project = tutorialProject({
  id: 'montecarlo-rc',
  name: 'Monte Carlo de un filtro RC',
  kind: 'analog',
  circuit: new CircuitBuilder()
    .add('v1', 'power.ac-voltage', 0, 0, { amplitude: 1, frequency: 1000 })
    .add('r1', 'passive.resistor', 6, 0, { resistance: 1000 })
    .add('c1', 'passive.capacitor', 18, 0, { capacitance: 100e-9 }, { rotation: 90 })
    .add('vm1', 'instrument.voltmeter', 26, 0, {}, { rotation: 90 })
    .add('gnd1', 'power.ground', 0, 12)
    .wire('v1.+', 'r1.1')
    .chain('r1.2', 'c1.1', 'vm1.+')
    .chain('v1.-', 'c1.2', 'vm1.-', 'gnd1.G')
    .build(),
  simulation: { analysis: 'ac', ac: { sweep: 'dec', points: 20, fStart: 10, fStop: 1e6 }, variation: { mode: 'montecarlo', monteCarlo: { runs: 100, seed: 1, resistor: 5, capacitor: 10, inductor: 10, gain: 50 } } },
});

/** Un 7805 con 0,5 A y un TIP31C de seguidor con 0,6 A: el primero va sin disipador y el segundo
 * lo lleva. La carga es una fuente de corriente: una resistencia de 1/4 W se quemaría antes. */
export const hotParts: Project = tutorialProject({
  id: 'termico',
  name: 'Disipadores para 7805 y TIP31C',
  kind: 'analog',
  circuit: new CircuitBuilder()
    .add('v1', 'power.dc-voltage', 0, 0, { voltage: 12 })
    .add('u1', 'power.regulator-7805', 8, 0)
    .add('i1', 'power.dc-current', 24, 0, { current: 0.5 })
    .add('gnd1', 'power.ground', 0, 14)
    .wire('v1.+', 'u1.IN')
    .wire('u1.OUT', 'i1.+')
    .chain('v1.-', 'u1.GND', 'i1.-', 'gnd1.G')
    .add('v2', 'power.dc-voltage', 36, 0, { voltage: 5.7 })
    .add('v3', 'power.dc-voltage', 58, 0, { voltage: 12 })
    .add('q1', 'semiconductor.npn', 46, 0, { model: 'TIP31C', heatsink: 15 })
    .add('i2', 'power.dc-current', 50, 8, { current: 0.6 })
    .add('gnd2', 'power.ground', 36, 18)
    .wire('v2.+', 'q1.B')
    .wire('q1.C', 'v3.+')
    .wire('q1.E', 'i2.+')
    .chain('v2.-', 'i2.-', 'v3.-', 'gnd2.G')
    .build(),
  simulation: { analysis: 'op' },
});

/** Radio de AM con cuatro emisoras y ruido, sintonizada en 1,2 MHz. */
export const crowdedBand: Project = {
  ...withProps(
    withProps(radioAm.project, 'ant1', { carrier1: 0.9e6, audio1: 1000, carrier2: 1.2e6, audio2: 2000, carrier3: 1.5e6, audio3: 3000, level3: 60, carrier4: 1.8e6, audio4: 4000, level4: 40, noise: 0.5 }),
    'cv1',
    { position: 46.7 },
  ),
  id: 'radio-cuatro-emisoras',
  name: 'Radio AM con cuatro emisoras y ruido',
  simulation: { analysis: 'tran', tran: { step: 25e-9, stop: 2e-3 } },
};

export const projectFile = async (project: Project): Promise<string> => serializeProjectFile(await createProjectFile(project, { name: 'Electronics Lab', version: '0.1.0' }));

/** Importa el proyecto como lo haría una persona y lo abre en el editor. */
export async function openProject(page: Page, project: Project): Promise<void> {
  await page.goto('/');
  await page.getByTestId('import-input').setInputFiles({ name: `${project.id}.elab.json`, mimeType: 'application/json', buffer: Buffer.from(await projectFile(project)) });
  await page.getByRole('link', { name: new RegExp(project.name) }).click();
  await page.getByTestId('circuit-canvas').locator('canvas').first().waitFor();
}
