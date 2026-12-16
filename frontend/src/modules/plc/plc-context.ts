import { createContext, useContext } from 'react';
import { useStore } from 'zustand';
import type { PlcState, PlcStore } from '../../stores/plc-store';

export const PlcContext = createContext<PlcStore | null>(null);

export function usePlcStore(): PlcStore {
  const store = useContext(PlcContext);
  if (!store) throw new Error('usePlc fuera de PlcContext');
  return store;
}

export function usePlc<T>(selector: (s: PlcState) => T): T {
  return useStore(usePlcStore(), selector);
}
