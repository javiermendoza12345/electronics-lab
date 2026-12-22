/** Empieza el recorrido guiado; su circuito y las piezas del catálogo se cargan solo entonces. */
export const launchTour = (): Promise<void> => import('./start').then((m) => m.startTour());
