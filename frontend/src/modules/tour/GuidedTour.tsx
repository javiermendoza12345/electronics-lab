import { formatEngineering } from '@elab/component-sdk';
import type { Netlist } from '@elab/netlist';
import { ArrowRight, CheckCircle2, Compass, RotateCcw, Wand2, X } from 'lucide-react';
import { useEffect, useState, type ReactNode, type RefObject } from 'react';
import { useIsActiveTab } from '../../app/active-tab';
import { t } from '../../app/i18n';
import { NARROW_PX, revealPanels, type PanelId } from '../../app/panel-layout';
import { academyHref, practicesHref } from '../../app/router';
import { TOUR_STEPS, endTour, goToStep, useTour, type TourStep } from '../../app/tour';
import { Rich } from '../academy/Rich';
import { useEditor, useEditorStore } from '../editor/editor-context';
import { TourMarks, TourRing } from './TourMarks';
import { LED_TYPE, RESISTOR_ID, autoAdvance, settleLed, shownStep, solveStep, tourFacts, type TourFacts } from './progress';
import { launchTour } from './launch';

/** Paneles que necesita ver cada paso; se despliegan al llegar a él. */
const PANELS: Partial<Readonly<Record<TourStep, readonly PanelId[]>>> = {
  place: ['library'],
  run: ['simulation'],
  value: ['sidebar', 'properties', 'simulation'],
};

export interface TourDeps {
  readonly projectId: string;
  readonly netlist: Netlist;
  /** Corriente de cada LED si hay una simulación del circuito actual; null si no la hay. */
  readonly currents: ReadonlyMap<string, number> | null;
  readonly simulate: () => void;
}

/** Todo lo que el recorrido muestra en un editor: null si no se está haciendo en este proyecto. */
export function useTourView({ projectId, netlist, currents, simulate }: TourDeps) {
  const tour = useTour();
  const store = useEditorStore();
  const circuit = useEditor((s) => s.history.present);
  const active = tour.status === 'active' && tour.projectId === projectId;
  const facts = active ? tourFacts(circuit, netlist) : null;
  const shown = active && facts ? shownStep(tour.step, facts) : null;
  const next = shown && facts ? autoAdvance(shown, facts) : null;
  useEffect(() => {
    if (!next) return;
    if (next === 'wire') settleLed(store);
    goToStep(next);
  }, [next, store]);
  useEffect(() => {
    const panels = shown ? PANELS[shown] : undefined;
    if (panels) revealPanels(panels, window.innerWidth < NARROW_PX);
  }, [shown]);
  if (!shown || !facts) return null;
  const current = facts.led === null ? undefined : currents?.get(facts.led);
  const solve = () => {
    solveStep(shown, store);
    if (shown === 'run' || shown === 'value') simulate();
  };
  return { shown, facts, current, solve };
}

export type TourView = NonNullable<ReturnType<typeof useTourView>>;

/** Franja con la explicación del paso, encima del lienzo para no tapar el circuito. */
export function TourBar({ view }: { readonly view: TourView }) {
  const { shown, facts } = view;
  const index = TOUR_STEPS.indexOf(shown);
  const next = TOUR_STEPS[index + 1];
  const { title, text, done } = describe(view);
  const manual = shown === 'welcome' || shown === 'help' || done;
  return (
    <section aria-label={t('Recorrido guiado')} data-tour-step={shown} className="flex min-h-24 shrink-0 animate-fade-in flex-wrap items-center gap-x-4 gap-y-2 border-b border-blue-200 bg-blue-50 px-4 py-2.5">
      <Compass size={22} className="shrink-0 text-blue-800" aria-hidden="true" />
      <div className="min-w-64 flex-1" aria-live="polite">
        <p className="text-[11px] font-medium text-blue-800">{t('Paso {0} de {1}', { 0: index + 1, 1: TOUR_STEPS.length })}</p>
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
          {done ? <CheckCircle2 size={16} className="shrink-0 text-emerald-600" aria-hidden="true" /> : null}
          {title}
        </h2>
        <p className="mt-0.5 text-sm text-slate-700">
          <Rich text={text} />
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <Actions view={view} manual={manual} />
        {manual && next && !facts.broken ? (
          <button type="button" onClick={() => goToStep(next)} className="btn-primary">
            {t('Siguiente')} <ArrowRight size={15} />
          </button>
        ) : null}
        <button type="button" onClick={endTour} title={t('Salir del recorrido')} aria-label={t('Salir del recorrido')} className="tool-btn">
          <X size={16} />
        </button>
      </div>
    </section>
  );
}

function Actions({ view, manual }: { readonly view: TourView; readonly manual: boolean }) {
  const { shown, facts, solve } = view;
  if (shown === 'end') {
    return (
      <>
        <a href={academyHref} onClick={endTour} className="btn-primary">
          {t('Ir a la Academia')}
        </a>
        <a href={practicesHref} onClick={endTour} className="btn-secondary">
          {t('Ver las prácticas')}
        </a>
        <button type="button" onClick={endTour} className="btn-ghost">
          {t('Seguir con este circuito')}
        </button>
      </>
    );
  }
  if (needsCircuit(shown) && facts.broken) return <Restart />;
  if (manual) return null;
  return (
    <button type="button" onClick={solve} className="btn-secondary">
      <Wand2 size={15} /> {t('Hacerlo por mí')}
    </button>
  );
}

function Restart() {
  const [busy, setBusy] = useState(false);
  const restart = () => {
    setBusy(true);
    launchTour().catch(() => setBusy(false));
  };
  return (
    <button type="button" disabled={busy} onClick={restart} className="btn-primary">
      <RotateCcw size={15} /> {t('Empezar con un circuito nuevo')}
    </button>
  );
}

const needsCircuit = (step: TourStep): boolean => step === 'place' || step === 'wire' || step === 'run' || step === 'value';

interface StepText {
  readonly title: string;
  readonly text: string;
  /** La acción del paso ya está hecha: se felicita y se espera a «Siguiente». */
  readonly done: boolean;
}

function describe({ shown, facts, current }: TourView): StepText {
  const todo = (title: string, text: string): StepText => ({ title, text, done: false });
  if (needsCircuit(shown) && facts.broken) return todo(t('Falta una parte del circuito'), t('Se ha borrado una pieza o un cable que ya venía puesto. Pulsa **Ctrl+Z** para recuperarlo o empieza con un circuito nuevo.'));
  switch (shown) {
    case 'welcome':
      return todo(t('Vas a encender tu primer LED'), t('Este es tu banco de trabajo. Ya hay una fuente de 5 V, una resistencia y la tierra (0 V). Falta el LED: lo pones tú. Son unos tres minutos.'));
    case 'place':
      return todo(t('Coloca el LED'), t('En la lista de la izquierda, haz clic en **LED** y luego en el hueco marcado del lienzo.'));
    case 'wire':
      return wireText(facts);
    case 'run':
      return current === undefined
        ? todo(t('Ponlo en marcha'), t('Pulsa el botón verde **Simular**: el programa calcula las tensiones y corrientes del circuito.'))
        : { title: t('¡Encendido!'), text: t('Por el LED pasan **{0}**. Abajo tienes ese dato y la tensión de cada punto del circuito.', { 0: formatEngineering(current, 'A', 3) }), done: true };
    case 'value':
      return valueText(facts, current);
    case 'help':
      return todo(t('Si algo no funciona, pregunta'), t('**¿Por qué no funciona?**, abajo a la derecha, revisa tu circuito y explica cómo arreglarlo. Y con **Ctrl+K** encuentras cualquier función por su nombre.'));
    case 'end':
      return { title: t('Ya sabes lo básico'), text: t('Colocar, conectar, simular y cambiar valores: con eso se arma cualquier circuito. Este queda guardado en tus proyectos.'), done: true };
  }
}

function wireText(facts: TourFacts): StepText {
  const title = t('Une el LED con cables');
  if (facts.reversed) return { title: t('El LED está al revés'), text: t('La corriente entra por el ánodo (**+**) y sale por el cátodo (**−**). Pulsa **Ctrl+Z** para quitar el cable y conéctalo como indican las marcas.'), done: false };
  const text = facts.missing.length > 1 ? t('Haz clic en el punto **1** y después en el **2**: así se traza un cable. Luego harás lo mismo con el otro lado del LED.') : t('Falta un cable: del punto **1** al **2**, para que la corriente vuelva a la fuente.');
  return { title, text, done: false };
}

function valueText(facts: TourFacts, current: number | undefined): StepText {
  if (!facts.bigResistor) return { title: t('Cambia una pieza y compara'), text: t('Haz clic en la resistencia **R1**, escribe **3.3k** en su valor, a la derecha, y pulsa Intro.'), done: false };
  if (current === undefined) return { title: t('Vuelve a simular'), text: t('Los resultados de antes ya no valen, porque el circuito cambió. Pulsa **Simular** otra vez.'), done: false };
  return { title: t('Ahora brilla menos'), text: t('Con más resistencia pasa menos corriente: **{0}**. Por eso la resistencia protege al LED.', { 0: formatEngineering(current, 'A', 3) }), done: true };
}

/** Señala dónde hacer clic: un aro sobre el botón del paso o marcas sobre el lienzo. */
export function TourPointer({ view, root }: { readonly view: TourView; readonly root: RefObject<HTMLElement | null> }) {
  const activeTab = useIsActiveTab();
  const placing = useEditor((s) => s.tool.kind === 'place');
  const selected = useEditor((s) => s.selection.has(`c:${RESISTOR_ID}`));
  const target = activeTab ? ringTarget(view, placing, selected) : null;
  return target ? <TourRing key={target} root={root} selector={target} /> : null;
}

function ringTarget({ shown, facts, current }: TourView, placing: boolean, selected: boolean): string | null {
  if (needsCircuit(shown) && facts.broken) return null;
  const run = '[data-tour="run"]';
  if (shown === 'place') return placing ? null : `[data-tour="${LED_TYPE}"]`;
  if (shown === 'run') return current === undefined ? run : null;
  if (shown === 'value' && !facts.bigResistor) return selected ? '[data-tour="properties"]' : null;
  if (shown === 'value') return current === undefined ? run : null;
  return shown === 'help' ? '[data-tour="tutor"]' : null;
}

/** Marcas del paso encima del lienzo. */
export function TourCanvasMarks({ view }: { readonly view: TourView }): ReactNode {
  const { shown, facts } = view;
  if (facts.broken) return null;
  if (shown === 'place') return <TourMarks slot />;
  if (shown === 'wire') return <TourMarks link={facts.reversed ? undefined : facts.missing[0]} />;
  if (shown === 'value' && !facts.bigResistor) return <TourMarks component={RESISTOR_ID} />;
  return null;
}
