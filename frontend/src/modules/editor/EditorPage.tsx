import { BOARDS } from '@elab/arduino';
import { liveReadings } from '../../stores/installation';
import { buildNetlist, pinKey, type Netlist } from '@elab/netlist';
import type { Circuit, ImportedBoard, Project } from '@elab/schema';
import { PanelRightClose, PanelRightOpen, Pin, SlidersHorizontal, X } from 'lucide-react';
import type Konva from 'konva';
import { lazy, memo, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { editContext, resolveType } from '../../app/catalog';
import { closeFlyout, openFlyout, togglePanelLayout, useFlyout, usePanelLayout } from '../../app/panel-layout';
import { checkForUpdate } from '../../app/pwa';
import { dashboardHref, galleryShareHref, navigate } from '../../app/router';
import { updateTab } from '../../app/tabs';
import { expandCircuit, usePartsVersion } from '../../app/user-parts';
import { useTheme, useThemePreference } from '../../app/theme';
import { useViewMode } from '../../app/view-mode';
import { downloadText, exportFileName, projects } from '../../storage';
import { connectivity } from '../../stores/circuit/connectivity';
import { digitalReadings, litProbes } from '../../stores/digital';
import { instrumentReadings, netVoltages, opDiodeCurrents, probeReadings } from '../../stores/simulation';
import { adviceMarks, useAdvice } from './AdvicePanel';
import { encodeShare, shareUrl, withoutBoard } from '../../app/share';
import { createEditorStore, currentProject, type EditorStore } from '../../stores/editor-store';
import { batteryCharges, buildArtLive, opIndicator, transientTraces, useLiveTraces } from './art-live';
import { CircuitCanvas, GRID_PX, type LiveOverlayState } from './CircuitCanvas';
import { circuitSvg, downloadUrl, stagePng } from './export-image';
import { gerberZip } from './pcb/gerber';
import { pcbLayout, type PcbLayout } from './pcb/layout';
import { sheetsPdf } from './pcb/pdf';
import type { KicadOptions } from './kicad/export';
import { pcbSheets } from './pcb/sheets';
import { wireProbe } from './wire-probe';
import { ComponentLibrary } from './ComponentLibrary';
import { CommandPalette, usePaletteShortcut } from './CommandPalette';
import { editorCommands } from './palette-commands';
import { EditorContext, useEditor } from './editor-context';
import { NetlistPanel, SectionToggle } from './NetlistPanel';
import { CollapsedRail, FloatingPanel, PanelButton, PanelResizer } from './PanelToggle';
import { usePanelSize } from '../../app/panel-sizes';
import { ZoomControls } from './ZoomControls';
import { SimulationPanel } from './SimulationPanel';
import { PropertiesPanel } from './PropertiesPanel';
import { StatusBar } from './StatusBar';
import { Toolbar } from './Toolbar';
import { TutorPanel } from './TutorPanel';
import { useHelpLocked } from '../../app/exam';
import type { PcbExport } from './ToolbarMenus';
import { useAutosave } from './useAutosave';
import { SyncBanner, type SyncActions } from './SyncBanner';
import { useShortcuts } from './useShortcuts';
import { useRealtime } from './useRealtime';
import { useSimulation } from './useSimulation';
import { useTune } from './useTune';
import { t } from '../../app/i18n';
import { TourBar, TourCanvasMarks, TourPointer, useTourView } from '../tour/GuidedTour';
import { launchTour } from '../tour/launch';
import { LiveBadge } from '../collab/LiveBadge';
import { PeerOverlay, useSendPresence } from '../collab/PeerOverlay';
import { useCollab } from '../collab/useCollab';

type Loaded =
  | { readonly state: 'loading' }
  | { readonly state: 'error'; readonly message: string }
  | { readonly state: 'ready'; readonly store: EditorStore }
  | { readonly state: 'plc'; readonly project: Project };

// Los proyectos de PLC tienen su propio editor (Ladder, FBD, ST), que se carga aparte.
/** Vista 3D de la placa: three.js solo se descarga al abrirla. */
const Board3DView = lazy(() => import('./pcb/Board3DView'));
/** Yjs y la conexión entre navegadores solo se descargan al invitar a alguien. */
const CollabDialog = lazy(() => import('../collab/CollabDialog'));
/** Asistente que arma un circuito desde una descripción: se carga al abrirlo. */
const AssistantDialog = lazy(() => import('./AssistantDialog'));
const TruthTableDialog = lazy(() => import('./TruthTableDialog'));
/** Informe de práctica en PDF: se carga al abrirlo. */
const ReportDialog = lazy(() => import('../report/ReportDialog').then((m) => ({ default: m.ReportDialog })));
const VersionsDialog = lazy(() => import('../versions/VersionsDialog').then((m) => ({ default: m.VersionsDialog })));
/** Diseño de placa a dos caras, reglas y materiales: se carga al abrirlo. */
const PcbStudio = lazy(() => import('./pcb/PcbStudio'));
const BreadboardGuide = lazy(() => import('./breadboard/BreadboardGuide'));
const PlcPage = lazy(() => import('../plc/PlcPage').then((m) => ({ default: m.PlcPage })));

/**
 * Un proyecto abierto en su pestaña. `onClose` cierra la pestaña; recargar (al elegir la
 * versión guardada en otra pestaña del navegador) vuelve a leerlo del almacén.
 */
export function EditorPage({ projectId, onClose }: { readonly projectId: string; readonly onClose?: () => void }) {
  const [loaded, setLoaded] = useState<Loaded>({ state: 'loading' });
  const [generation, setGeneration] = useState(0);
  const reload = useCallback(() => {
    setLoaded({ state: 'loading' });
    setGeneration((g) => g + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    projects()
      .load(projectId)
      .then((r) => {
        if (cancelled) return;
        if (!r.ok) setLoaded({ state: 'error', message: r.message });
        else if (r.project.kind === 'plc') setLoaded({ state: 'plc', project: r.project });
        else setLoaded({ state: 'ready', store: createEditorStore(r.project, editContext) });
        if (r.ok) updateTab(projectId, { name: r.project.name, plc: r.project.kind === 'plc' });
      })
      .catch((e: unknown) => {
        if (!cancelled) setLoaded({ state: 'error', message: e instanceof Error ? e.message : String(e) });
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, generation]);
  const sync: SyncActions = { reload, close: onClose ?? (() => navigate(dashboardHref)) };

  if (loaded.state === 'loading') return <p className="p-8 text-slate-600">{t('Abriendo proyecto…')}</p>;
  if (loaded.state === 'error') {
    return (
      <div className="mx-auto max-w-lg space-y-4 p-8">
        <p role="alert" className="text-red-800">
          {loaded.message}
        </p>
        <div className="flex gap-3">
          <a href={dashboardHref} className="text-blue-800 underline">
            {t('Volver a mis proyectos')}
          </a>
          {onClose ? (
            <button type="button" onClick={onClose} className="text-blue-800 underline">
              {t('Cerrar pestaña')}
            </button>
          ) : null}
        </div>
      </div>
    );
  }
  if (loaded.state === 'plc') {
    return (
      <Suspense fallback={<p className="p-8 text-slate-600">{t('Cargando editor de PLC…')}</p>}>
        <PlcPage key={generation} project={loaded.project} sync={sync} />
      </Suspense>
    );
  }
  return (
    <EditorContext.Provider value={loaded.store}>
      <Editor store={loaded.store} sync={sync} />
    </EditorContext.Provider>
  );
}

function Editor({ store, sync }: { readonly store: EditorStore; readonly sync: SyncActions }) {
  const onRename = useCallback((name: string) => store.getState().renameProject(name), [store]);
  const { status, flush, keepMine } = useAutosave(store, currentProject, { onRename });
  const save = useCallback(() => void flush(), [flush]);
  const projectName = useEditor((s) => s.project.name);
  useEffect(() => updateTab(store.getState().project.id, { name: projectName }), [store, projectName]);
  useShortcuts(store, save);
  const session = useCollab(store, currentProject);
  const canvasArea = useRef<HTMLDivElement>(null);
  useSendPresence(session, canvasArea);
  const [dialog, setDialog] = useState<'versions' | 'collab' | 'assistant' | 'truth-table' | 'report' | null>(null);
  const closeDialog = useCallback(() => setDialog(null), []);
  const openVersions = useCallback(() => setDialog('versions'), []);
  const openCollab = useCallback(() => setDialog('collab'), []);
  const openAssistant = useCallback(() => setDialog('assistant'), []);
  const openTruthTable = useCallback(() => setDialog('truth-table'), []);
  const openReport = useCallback(() => setDialog('report'), []);
  const publish = useCallback(() => navigate(galleryShareHref(store.getState().project.id)), [store]);
  const getProject = useCallback(() => currentProject(store.getState()), [store]);
  const circuit = useEditor((s) => s.history.present);
  const highlightNet = useEditor((s) => s.highlightNet);
  const output = useEditor((s) => s.output);
  const fresh = useEditor((s) => s.output !== null && s.output.circuitRevision === s.circuitRevision);
  const digitalMode = useEditor((s) => s.project.simulation.analysis === 'digital');
  const digitalOutput = useEditor((s) => s.digitalOutput);
  const digitalFresh = useEditor((s) => s.digitalOutput !== null && s.digitalOutput.circuitRevision === s.circuitRevision);
  const shownDigital = digitalMode && digitalFresh ? digitalOutput : null;
  const { run, runOnce, stop } = useSimulation(store);
  const realtime = useRealtime(store);
  const tune = useTune(store, runOnce, realtime);
  const live = useEditor((s) => s.live);
  const pressed = useEditor((s) => s.pressed);
  const liveFrame = live.status === 'running' ? live.frame : null;

  // Editar una pieza propia cambia su definición sin cambiar el circuito.
  const partsVersion = usePartsVersion();
  const netlist = useMemo(() => {
    // La misma netlist que se simula: con los bloques sustituidos por su contenido.
    try {
      return buildNetlist(expandCircuit(circuit), { resolve: resolveType });
    } catch {
      return buildNetlist(circuit, { resolve: resolveType });
    }
    // partsVersion: rehace la netlist al editar una pieza propia.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [circuit, partsVersion]);
  // Piezas desconocidas: probablemente el proyecto es de una versión más nueva de la app.
  const unknownTypes = netlist.diagnostics.some((d) => d.code === 'UNKNOWN_COMPONENT_TYPE');
  useEffect(() => {
    if (unknownTypes) checkForUpdate();
  }, [unknownTypes]);
  const conn = useMemo(() => {
    const sockets = new Set(circuit.components.filter((c) => resolveType(c.typeId)?.socket === true).map((c) => c.id));
    return connectivity(circuit, netlist, sockets);
  }, [circuit, netlist]);
  const highlightPins = useMemo(() => {
    const net = netlist.nets.find((n) => n.id === highlightNet);
    return new Set(net ? net.pins.map((p) => pinKey(p.componentId, p.pinId)) : []);
  }, [netlist, highlightNet]);

  // Las lecturas solo se muestran mientras correspondan al circuito actual.
  // En tiempo real mandan los fotogramas del motor; si no, el último punto de operación.
  const readings = useMemo(() => {
    if (liveFrame) return new Map([...liveReadings(circuit.components, liveFrame), ...probeReadings(liveFrame.circuit, (i) => liveFrame.probes[i])]);
    if (shownDigital) return digitalReadings(shownDigital.circuit, shownDigital.result);
    return output && fresh ? instrumentReadings(output.circuit, output.result) : undefined;
  }, [liveFrame, shownDigital, output, fresh, circuit.components]);
  const overlay = useMemo((): LiveOverlayState | undefined => {
    if (liveFrame) {
      const lit = (liveFrame.circuit.mcus ?? []).filter((m) => liveFrame.pins[`${m.componentId}:${BOARDS[m.board]?.ledPin ?? ''}`] === 'high');
      return { ledCurrents: new Map(Object.entries(liveFrame.diodeCurrents)), litBoards: new Set(lit.map((m) => m.componentId)), pressed, litProbes: new Set() };
    }
    if (live.status === 'running' || live.status === 'loading') return { ledCurrents: new Map(), litBoards: new Set(), pressed, litProbes: new Set() };
    if (shownDigital) return { ledCurrents: new Map(), litBoards: new Set(), pressed: new Set(), litProbes: litProbes(shownDigital.circuit, shownDigital.result) };
    if (output && fresh) return { ledCurrents: opDiodeCurrents(output.circuit, output.result), litBoards: new Set(), pressed: new Set(), litProbes: new Set() };
    return undefined;
  }, [liveFrame, live.status, pressed, shownDigital, output, fresh]);
  const liveTraces = useLiveTraces(liveFrame);
  const artLive = useMemo(() => {
    const op = output && fresh ? output : null;
    return buildArtLive({
      overlay,
      readings,
      circuit: liveFrame?.circuit ?? op?.circuit ?? null,
      indicators: (id) => (liveFrame ? liveFrame.indicators[id] : op ? opIndicator(op.circuit, op.result, id) : undefined),
      traces: liveFrame ? liveTraces : op ? transientTraces(op.circuit, op.result) : new Map(),
      devices: liveFrame?.devices,
      time: liveFrame?.time,
      charges: liveFrame ? batteryCharges({ frame: liveFrame }) : op ? batteryCharges(op) : undefined,
    });
  }, [overlay, readings, liveFrame, output, fresh, liveTraces]);
  // Un fusible fundido se dibuja con el hilo roto.
  const damaged = useEditor((s) => s.damaged);
  const artLiveShown = useMemo(() => {
    const blown = [...damaged.values()].filter((d) => d.kind === 'blown');
    if (blown.length === 0) return artLive;
    const next = new Map(artLive);
    for (const d of blown) next.set(d.componentId, { ...next.get(d.componentId), active: true });
    return next;
  }, [artLive, damaged]);
  const advice = useAdvice();
  const warnings = useMemo(() => adviceMarks(advice), [advice]);
  const liveRunning = live.status === 'running';
  // En el análisis digital, un clic sobre una entrada lógica cambia su valor y vuelve a simular.
  const toggleInput = useCallback(
    (componentId: string) => {
      const s = store.getState();
      const inst = s.history.present.components.find((c) => c.id === componentId);
      if (!inst) return;
      const next = String(inst.props['value'] ?? '0') === '1' ? '0' : '1';
      if (s.setProperty(componentId, 'value', next) === null) void run();
    },
    [store, run],
  );
  const voltages = useMemo(() => (output && fresh ? netVoltages(output.result) : undefined), [output, fresh]);

  const onExport = useCallback(async () => {
    await flush();
    const project: Project = currentProject(store.getState());
    downloadText(exportFileName(project.name), await projects().exportText(project));
  }, [flush, store]);
  const onShareLink = useCallback(async () => {
    await flush();
    return shareUrl(await encodeShare(await projects().exportText(withoutBoard(currentProject(store.getState())))));
  }, [flush, store]);

  const stage = useRef<Konva.Stage | null>(null);
  const onStage = useCallback((st: Konva.Stage | null) => {
    stage.current = st;
  }, []);
  const theme = useTheme();
  const imageName = (ext: string): string => exportFileName(store.getState().project.name).replace(/\.[^.]+$/, `.${ext}`);
  const onPng = () => {
    const st = stage.current;
    const url = st ? stagePng(st, store.getState().history.present, resolveType, GRID_PX, theme === 'dark' ? '#0f172a' : '#ffffff') : null;
    if (url) downloadUrl(imageName('png'), url);
  };
  const probe = useCallback(
    (wireId: string) =>
      wireProbe({ circuit: store.getState().history.present, wireId, net: conn.netOfWire.get(wireId), analog: output && fresh ? output.circuit : null, result: output && fresh ? output.result : null }),
    [store, conn, output, fresh],
  );
  const onSvg = () => downloadText(imageName('svg'), circuitSvg(store.getState().history.present, resolveType, GRID_PX), 'image/svg+xml');
  const [board3d, setBoard3d] = useState<{ layout: PcbLayout; name: string } | null>(null);
  const closeBoard3d = useCallback(() => setBoard3d(null), []);
  const [studio, setStudio] = useState<{ circuit: Circuit; name: string } | null>(null);
  const importedBoard = useEditor((s) => s.project.board);
  const closeStudio = useCallback(() => setStudio(null), []);
  const [guide, setGuide] = useState<{ circuit: Circuit; name: string; projectId: string } | null>(null);
  const closeGuide = useCallback(() => setGuide(null), []);
  const onPcb = (kind: PcbExport) => {
    const { project, history } = store.getState();
    if (kind === 'studio') setStudio({ circuit: history.present, name: project.name });
    else if (kind === 'breadboard') setGuide({ circuit: history.present, name: project.name, projectId: project.id });
    else if (project.board) void outputImported(kind, project.board, history.present);
    else if (kind === 'kicad') void outputKicad();
    else outputPcb(kind, pcbLayout(history.present, resolveType));
  };
  const downloadBytes = (bytes: Uint8Array<ArrayBuffer>, type: string, suffix: string) => {
    const url = URL.createObjectURL(new Blob([bytes], { type }));
    downloadUrl(imageName('pdf').replace(/(\.elab)?\.pdf$/, suffix), url);
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };
  /** Con una placa de KiCad en el proyecto, todas las salidas son de esa placa. */
  const outputImported = async (kind: Exclude<PcbExport, 'studio' | 'breadboard'>, board: ImportedBoard, circuit: Circuit) => {
    try {
      const [{ openBoard }, { boardLayout }] = await Promise.all([import('./kicad/board-file'), import('./kicad/board-layout')]);
      const open = await openBoard(board);
      // Con zonas sin rellenar faltaría cobre: la ventana de diseño lo explica.
      if (kind === 'gerber' && open.file.unfilled > 0) setStudio({ circuit, name: store.getState().project.name });
      else if (kind === 'kicad') await outputKicad({ board: open });
      else outputPcb(kind, boardLayout(open, circuit, resolveType));
    } catch {
      // La ventana de diseño explica por qué no se puede abrir la placa y deja quitarla.
      setStudio({ circuit, name: store.getState().project.name });
    }
  };
  /** Sin placa elegida en la ventana de diseño sale una de dos caras con plano de tierra. */
  const outputKicad = async (options: KicadOptions = {}) => {
    const { project, history } = store.getState();
    const { kicadZip } = await import('./kicad/export');
    downloadBytes(kicadZip(history.present, project.name, resolveType, options), 'application/zip', '-kicad.zip');
  };
  const outputPcb = (kind: Exclude<PcbExport, 'studio' | 'kicad' | 'breadboard'>, layout: PcbLayout) => {
    const { project } = store.getState();
    if (kind === '3d') {
      setBoard3d({ layout, name: project.name });
      return;
    }
    if (kind === 'pdf') downloadBytes(sheetsPdf(pcbSheets(layout, project.name), project.name), 'application/pdf', '-placa.pdf');
    else downloadBytes(gerberZip(layout, project.name), 'application/zip', '-gerber.zip');
  };

  const [paletteOpen, setPaletteOpen] = useState(false);
  const togglePalette = useCallback(() => setPaletteOpen((open) => !open), []);
  usePaletteShortcut(togglePalette);
  const [tutorOpen, setTutorOpen] = useState(false);
  const closeTutor = useCallback(() => setTutorOpen(false), []);
  // En un examen sin ayudas ni el tutor ni el asistente están disponibles, ni siquiera en otro proyecto.
  const tutorLocked = useHelpLocked();
  const viewMode = useViewMode();
  const themePreference = useThemePreference();
  const interactive = useEditor((s) => s.project.simulation.analysis === 'interactive');
  const simulate = () => (interactive ? void realtime.start() : void run());
  const editorRoot = useRef<HTMLDivElement>(null);
  const measured = liveFrame !== null || (output !== null && fresh);
  const tour = useTourView({ projectId: store.getState().project.id, netlist, currents: measured ? (overlay?.ledCurrents ?? null) : null, simulate });
  const getCommands = () =>
    editorCommands({
      store,
      simulate,
      stop: () => (interactive ? realtime.stop() : stop()),
      save,
      exportProject: () => void onExport(),
      png: onPng,
      svg: onSvg,
      pcb: onPcb,
      report: openReport,
      versions: openVersions,
      collaborate: openCollab,
      publish,
      tutor: tutorLocked ? null : () => setTutorOpen(true),
      tour: tutorLocked ? null : () => void launchTour(),
      assistant: tutorLocked ? null : openAssistant,
      truthTable: tutorLocked ? null : openTruthTable,
      viewMode,
      theme: themePreference,
    });

  return (
    <div ref={editorRoot} className="flex h-full flex-col bg-slate-50">
      {tour ? <TourPointer view={tour} root={editorRoot} /> : null}
      <SyncBanner status={status} onKeepMine={() => void keepMine()} {...sync} />
      {paletteOpen ? <CommandPalette getCommands={getCommands} onClose={() => setPaletteOpen(false)} /> : null}
      {studio ? (
        <Suspense fallback={null}>
          {/* Con la vista 3D encima, Esc cierra primero la vista. */}
          <PcbStudio circuit={studio.circuit} name={studio.name} onClose={board3d ? closeBoard3d : closeStudio} board={importedBoard} onBoard={store.getState().setBoard} onOutput={(kind, layout, rules, board) => (kind === 'kicad' ? void outputKicad({ layout, rules, ...(board ? { board } : {}) }) : outputPcb(kind, layout))} />
        </Suspense>
      ) : null}
      {guide ? (
        <Suspense fallback={null}>
          <BreadboardGuide circuit={guide.circuit} name={guide.name} projectId={guide.projectId} onClose={closeGuide} />
        </Suspense>
      ) : null}
      {board3d ? (
        <Suspense fallback={null}>
          <Board3DView layout={board3d.layout} name={board3d.name} onClose={closeBoard3d} />
        </Suspense>
      ) : null}
      {dialog ? (
        <Suspense fallback={null}>
          {dialog === 'versions' ? <VersionsDialog getProject={getProject} onRestore={store.getState().restore} onClose={closeDialog} /> : null}
          {dialog === 'collab' ? <CollabDialog projectId={store.getState().project.id} onClose={closeDialog} /> : null}
          {dialog === 'report' ? <ReportDialog onMeasure={() => void run()} onDownload={(bytes) => downloadBytes(bytes, 'application/pdf', '-informe.pdf')} onClose={closeDialog} /> : null}
          {dialog === 'assistant' && !tutorLocked ? <AssistantDialog onClose={closeDialog} /> : null}
          {dialog === 'truth-table' && !tutorLocked ? <TruthTableDialog onClose={closeDialog} /> : null}
        </Suspense>
      ) : null}
      <Toolbar onAssistant={tutorLocked ? null : openAssistant} onTruthTable={tutorLocked ? null : openTruthTable} onVersions={openVersions} onCollaborate={openCollab} onPublish={publish} onPalette={togglePalette} status={status} onExport={() => void onExport()} onShareLink={onShareLink} onPng={onPng} onSvg={onSvg} onReport={openReport} onPcb={onPcb} />
      <div className="relative flex min-h-0 flex-1">
        <ComponentLibrary />
        <main className="flex min-w-0 flex-1 flex-col">
          {tour ? <TourBar view={tour} /> : null}
          <div ref={canvasArea} className="relative min-h-0 flex-1">
            <CircuitCanvas
              connectivity={conn}
              highlightPins={highlightPins}
              {...(readings ? { readings } : {})}
              warnings={warnings}
              {...(overlay ? { live: overlay } : {})}
              artLive={artLiveShown}
              onStage={onStage}
              probe={probe}
              {...(liveRunning ? { onPress: realtime.press } : {})}
              {...(digitalMode ? { onToggle: toggleInput } : {})}
              onTune={tune.onTune}
              tuneOverrides={tune.overrides}
              onOpenItem={openProperties}
              corner={ZOOM_CONTROLS}
            />
            {tour ? <TourCanvasMarks view={tour} /> : null}
            {session ? <PeerOverlay session={session} /> : null}
            <LiveBadge session={session} onOpen={openCollab} className="absolute right-3 top-2" />
            {tutorOpen && !tutorLocked ? <TutorPanel onClose={closeTutor} /> : null}
            <ToolHint />
            <ErrorToast />
          </div>
          <SimulationPanel onRun={() => void run()} onStop={stop} realtime={realtime} />
        </main>
        <RightSidebar netlist={netlist} voltages={voltages} />
      </div>
      <StatusBar tutor={{ open: tutorOpen, locked: tutorLocked, toggle: () => setTutorOpen((o) => !o) }} onRun={() => void run()} onStop={stop} realtime={realtime} />
    </div>
  );
}

const ZOOM_CONTROLS = <ZoomControls />;
/** Doble clic en una pieza: si la barra derecha está contraída, se abre sobre el lienzo. */
const openProperties = () => openFlyout('sidebar');

/** Barra derecha: Propiedades y Netlist, cada una contraíble; la barra entera con Ctrl+Alt+B. */
const RightSidebar = memo(function RightSidebar({ netlist, voltages }: { readonly netlist: Netlist; readonly voltages: ReadonlyMap<string, number> | undefined }) {
  const collapsed = usePanelLayout().sidebar;
  const open = useFlyout() === 'sidebar';
  if (!collapsed) return <Sidebar netlist={netlist} voltages={voltages} />;
  return (
    <>
      {open ? (
        <FloatingPanel side="right">
          <Sidebar netlist={netlist} voltages={voltages} floating />
        </FloatingPanel>
      ) : null}
      <CollapsedRail panel="sidebar" name={t('Mostrar propiedades y netlist')} title={t('Abrir propiedades y netlist sobre el lienzo (Ctrl+Alt+B las deja fijas)')} label={t('Propiedades · Netlist')} icon={<PanelRightOpen size={16} />} />
    </>
  );
});

function Sidebar({ netlist, voltages, floating = false }: { readonly netlist: Netlist; readonly voltages: ReadonlyMap<string, number> | undefined; readonly floating?: boolean }) {
  const layout = usePanelLayout();
  const width = usePanelSize('sidebar');
  const propsOpen = !layout.properties;
  let propsSize = 'shrink-0';
  if (propsOpen) propsSize = layout.netlist ? 'min-h-0 flex-1' : 'max-h-[55%] shrink-0';
  return (
    <aside style={width === null ? undefined : { width }} className="relative flex h-full w-72 shrink-0 flex-col border-l border-slate-200 bg-surface 2xl:w-80" aria-label={t('Propiedades y netlist')}>
      <PanelResizer panel="sidebar" label={t('Cambiar el ancho de la barra derecha')} />
      <div className={`flex min-h-0 flex-col ${propsSize}`}>
        <div className="flex items-center border-b border-slate-200 bg-slate-50 pr-1">
          <p className="min-w-0 flex-1">
            <SectionToggle label={t('Propiedades')} icon={<SlidersHorizontal size={13} />} collapsed={!propsOpen} controls="properties-body" onToggle={() => togglePanelLayout('properties')} />
          </p>
          {floating ? (
            <>
              <PanelButton label={t('Dejar fijo el panel (Ctrl+Alt+B)')} expanded onClick={() => togglePanelLayout('sidebar')}>
                <Pin size={14} />
              </PanelButton>
              <PanelButton label={t('Cerrar el panel')} expanded onClick={closeFlyout}>
                <X size={14} />
              </PanelButton>
            </>
          ) : (
            <PanelButton label={t('Ocultar barra lateral (Ctrl+Alt+B)')} expanded onClick={() => togglePanelLayout('sidebar')}>
              <PanelRightClose size={14} />
            </PanelButton>
          )}
        </div>
        <div id="properties-body" data-tour="properties" hidden={!propsOpen} className="min-h-0 overflow-y-auto">
          <PropertiesPanel />
        </div>
      </div>
      <NetlistPanel netlist={netlist} voltages={voltages} collapsed={layout.netlist} onToggle={() => togglePanelLayout('netlist')} />
    </aside>
  );
}

function ToolHint() {
  const tool = useEditor((s) => s.tool);
  const drafting = useEditor((s) => s.draft !== null);
  let text: string | null = null;
  if (drafting) text = t('Clic: codo · clic en pin, unión o cable: conectar · doble clic: terminar aquí · Esc: cancelar');
  else if (tool.kind === 'wire') text = t('Haz clic en un pin, una unión o un cable para empezar');
  else if (tool.kind === 'label') text = t('Haz clic en un pin, una unión o un cable para poner una etiqueta de red');
  else if (tool.kind === 'place') text = t('Clic para colocar {0} · Mayús: colocar varios · Esc: terminar', { 0: resolveType(tool.typeId)?.name ?? '' });
  if (!text) return null;
  return (
    <output className="pointer-events-none absolute left-1/2 top-2 -translate-x-1/2 animate-fade-in rounded-full bg-console/90 px-3 py-1 text-xs text-console-fg shadow-pop">
      {text}
    </output>
  );
}

function ErrorToast() {
  const error = useEditor((s) => s.error);
  const clear = useEditor((s) => s.clearError);
  useEffect(() => {
    if (!error) return;
    const t = setTimeout(clear, 5000);
    return () => clearTimeout(t);
  }, [error, clear]);
  if (!error) return null;
  return (
    <div role="alert" className="absolute bottom-10 left-1/2 flex -translate-x-1/2 animate-pop-in items-center gap-2 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 shadow-pop">
      {error}
      <button type="button" aria-label={t('Cerrar')} onClick={clear} className="rounded p-0.5 hover:bg-red-100">
        <X size={14} />
      </button>
    </div>
  );
}
