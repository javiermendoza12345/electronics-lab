import type { Check, CodeSample } from '@elab/academy';
import type { Project } from '@elab/schema';

/** Niveles de los proyectos de práctica, del más sencillo al más difícil. */
export const PRACTICE_LEVELS = ['novato', 'basico', 'intermedio', 'avanzado', 'experto'] as const;
export type PracticeLevel = (typeof PRACTICE_LEVELS)[number];

export const PRACTICE_LEVEL_LABELS: Readonly<Record<PracticeLevel, string>> = {
  novato: 'Novato',
  basico: 'Básico',
  intermedio: 'Intermedio',
  avanzado: 'Avanzado',
  experto: 'Experto',
};

export const PRACTICE_LEVEL_TEXT: Readonly<Record<PracticeLevel, string>> = {
  novato: 'Primeros circuitos con pilas, resistencias, LEDs y condensadores. Solo hace falta la ley de Ohm.',
  basico: 'Arduino desde cero: salidas, entradas, PWM, el monitor serie y el display de 7 segmentos.',
  intermedio: 'Transistores, fuentes de alimentación, lógica digital y periféricos de Arduino.',
  avanzado: 'Amplificadores operacionales, osciladores, control de motores y automatización con PLC.',
  experto: 'Sistemas completos: radio, audio, potencia, control PID, una ALU y un ascensor.',
};

/** Cómo se simula el proyecto; se deduce del tipo de proyecto y del análisis. */
export type PracticeDomain = 'analog' | 'arduino' | 'digital' | 'plc';

export const PRACTICE_DOMAIN_LABELS: Readonly<Record<PracticeDomain, string>> = {
  analog: 'Analógico',
  arduino: 'Arduino',
  digital: 'Digital',
  plc: 'PLC',
};

/** Variación que el alumno puede probar; si trae `apply`, su resultado también se verifica en CI. */
export interface PracticeVariation {
  readonly text: string;
  readonly apply?: (project: Project) => Project;
  readonly checks?: readonly Check[];
}

/**
 * Proyecto de práctica: un circuito o programa completo, listo para abrir en el simulador,
 * con su explicación. Los textos admiten el mismo Markdown reducido que la Academia.
 */
export interface PracticeProject {
  /** Identificador estable: forma parte de la URL. */
  readonly id: string;
  readonly level: PracticeLevel;
  readonly title: string;
  readonly summary: string;
  /** Qué se aprende, en etiquetas cortas. */
  readonly concepts: readonly string[];
  /** Cómo funciona el circuito, en párrafos. */
  readonly explanation: readonly string[];
  /** Qué hacer en el simulador para verlo funcionar. */
  readonly steps: readonly string[];
  readonly expected: string;
  readonly variations: readonly PracticeVariation[];
  readonly code?: CodeSample;
  readonly project: Project;
  /** Resultado esperado, verificado con los motores de simulación en CI. */
  readonly checks: readonly Check[];
  /**
   * Todas las prácticas analógicas se verifican con ngspice, el motor por defecto del editor, y
   * también con el MNA integrado. Con `engine: 'ngspice'` se omite el MNA, que no siempre
   * converge en los flancos de los osciladores que conmutan de golpe (multivibrador, 555…).
   */
  readonly engine?: 'ngspice';
}

export function practiceDomain(p: PracticeProject): PracticeDomain {
  return projectDomain(p.project);
}

/** Tipo de simulación de un proyecto cualquiera (práctica, reto o tarea). */
export function projectDomain(project: Project): PracticeDomain {
  if (project.kind === 'plc') return 'plc';
  if (project.kind === 'arduino' || (project.code?.length ?? 0) > 0) return 'arduino';
  if (project.kind === 'digital' || project.simulation.analysis === 'digital') return 'digital';
  return 'analog';
}
