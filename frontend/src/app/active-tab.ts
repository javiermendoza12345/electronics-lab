import { createContext, useContext } from 'react';

/**
 * Si el editor que lo lee es el de la pestaña visible. Los editores de las demás
 * pestañas siguen montados (conservan historial, vista y simulación) pero no deben
 * reaccionar al teclado.
 */
export const ActiveTabContext = createContext(true);

export const useIsActiveTab = (): boolean => useContext(ActiveTabContext);
