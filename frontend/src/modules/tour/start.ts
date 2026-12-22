import { CircuitBuilder, tutorialProject } from '@elab/academy';
import { t } from '../../app/i18n';
import { editorHref, navigate } from '../../app/router';
import { beginTour } from '../../app/tour';
import { projects } from '../../storage';
import { GROUND_ID, RESISTOR_ID, SOURCE_ID, START_OHMS } from './progress';

/** El circuito del recorrido: todo montado menos el LED, que lo pone quien empieza. */
export const tourProject = () =>
  tutorialProject({
    id: 'recorrido',
    name: t('Mi primer circuito'),
    kind: 'analog',
    circuit: new CircuitBuilder()
      .add(SOURCE_ID, 'power.dc-voltage', 0, 0, { voltage: 5 })
      .add(RESISTOR_ID, 'passive.resistor', 4, 0, { resistance: START_OHMS })
      .add(GROUND_ID, 'power.ground', 20, 6)
      .wire(`${SOURCE_ID}.+`, `${RESISTOR_ID}.1`)
      .wire(`${SOURCE_ID}.-`, `${GROUND_ID}.G`)
      .build(),
  });

/** Crea el proyecto del recorrido y lo abre en el primer paso. */
export async function startTour(): Promise<void> {
  const project = await projects().createFrom(tourProject());
  beginTour(project.id);
  navigate(editorHref(project.id));
}
