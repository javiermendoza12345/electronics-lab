import type { Achievements } from '@elab/content/practice';
import { useCallback, useEffect, useState } from 'react';
import { academy } from '../../storage';

/** El progreso de prácticas y retos se guarda con el de la Academia, con estas claves. */
export const practiceKey = (id: string): string => `practica:${id}`;
export const challengeKey = (id: string): string => `reto:${id}`;

const EMPTY: Achievements = { practices: new Set(), challenges: new Set() };

export async function loadAchievements(): Promise<Achievements> {
  const [practices, challenges] = await Promise.all([academy().completed('practica:'), academy().completed('reto:')]);
  return { practices, challenges };
}

/** Prácticas y retos completados; `reload` vuelve a leerlos tras marcar uno. */
export function useAchievements(): { readonly achievements: Achievements; readonly loaded: boolean; readonly reload: () => void } {
  const [state, setState] = useState<{ achievements: Achievements; loaded: boolean }>({ achievements: EMPTY, loaded: false });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    loadAchievements()
      .then((achievements) => {
        if (alive) setState({ achievements, loaded: true });
      })
      .catch(() => {
        if (alive) setState((s) => ({ ...s, loaded: true }));
      });
    return () => {
      alive = false;
    };
  }, [tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { ...state, reload };
}
