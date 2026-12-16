import { LEVELS, type Level, type Tutorial } from '@elab/academy';
import { introduccion } from './principiante/01-introduccion';
import { voltajeCorriente } from './principiante/02-voltaje-corriente';
import { leyOhm } from './principiante/03-ley-ohm';
import { serie } from './principiante/04-serie';
import { paralelo } from './principiante/05-paralelo';
import { multimetro } from './principiante/06-multimetro';
import { leds } from './principiante/08-leds';

/** Tutoriales de la Academia, en orden de nivel y de posición. */
export const TUTORIALS: readonly Tutorial[] = [introduccion, voltajeCorriente, leyOhm, serie, paralelo, multimetro, leds].sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level) || a.order - b.order);

export function tutorialById(id: string): Tutorial | undefined {
  return TUTORIALS.find((t) => t.id === id);
}

export function tutorialsOf(level: Level): Tutorial[] {
  return TUTORIALS.filter((t) => t.level === level);
}
