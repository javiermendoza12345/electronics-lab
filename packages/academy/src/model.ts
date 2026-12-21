import type { Project } from '@elab/schema';

/** Niveles de la Academia, en el orden en que se recorren. */
export const LEVELS = ['principiante', 'intermedio', 'avanzado'] as const;
export type Level = (typeof LEVELS)[number];

export const LEVEL_LABELS: Readonly<Record<Level, string>> = {
  principiante: 'Principiante',
  intermedio: 'Intermedio',
  avanzado: 'Avanzado',
};

/** Intervalo cerrado en unidades SI (voltios, amperios…). */
export interface Range {
  readonly min: number;
  readonly max: number;
}

/** Paso de un guion de co-simulación Arduino. Los tiempos van en segundos. */
export type ArduinoStep =
  | { readonly run: number }
  | { readonly press: string; readonly closed: boolean }
  | { readonly pot: string; readonly position: number }
  /** Magnitud que mide un sensor: lx de una LDR, °C de un termistor o de un LM75. */
  | { readonly sensor: string; readonly value: number }
  | { readonly serialIn: string }
  | { readonly expectPin: string; readonly level: 'high' | 'low' }
  | { readonly expectLed: string; readonly lit: boolean }
  /** Simula `window` segundos y mide la frecuencia (Hz) con que se enciende el LED. */
  | { readonly expectBlink: string; readonly window: number; readonly range: Range }
  | { readonly expectReading: string; readonly range: Range }
  /** Media desde el paso anterior de un motor (rpm) o un zumbador (voltios en bornes). */
  | { readonly expectActuator: string; readonly range: Range }
  | { readonly expectSerial: string }
  /** El último número completo recibido por el puerto serie está en el intervalo. */
  | { readonly expectSerialValue: Range };

/** Paso de un guion del PLC con su proceso. Los tiempos van en milisegundos. */
export type PlcStep =
  | { readonly run: number }
  | { readonly operate: number; readonly on: boolean }
  | { readonly expectOutput: number; readonly on: boolean }
  | { readonly expectState: string; readonly range: Range };

/**
 * Comprobación de un resultado. Se ejecuta con los mismos motores que el simulador (MNA,
 * digital por eventos, avr8js, PLC) sobre el proyecto del tutorial o del alumno.
 */
export type Check =
  /** Lectura de un voltímetro o amperímetro (punto de operación, o transitorio en `at` segundos). */
  | { readonly kind: 'reading'; readonly label: string; readonly component: string; readonly range: Range; readonly at?: number }
  /** Motor (rpm) o zumbador (voltios en bornes) en el punto de operación. */
  | { readonly kind: 'actuator'; readonly label: string; readonly component: string; readonly range: Range }
  /** LED encendido (más de 1 mA) o apagado en el punto de operación. */
  | { readonly kind: 'led'; readonly label: string; readonly component: string; readonly lit: boolean }
  /** Sonda lógica en el instante `at` (segundos) de la simulación digital. */
  | { readonly kind: 'logic'; readonly label: string; readonly component: string; readonly at: number; readonly value: 0 | 1 }
  /** Visualizador hexadecimal en el instante `at` (segundos). */
  | { readonly kind: 'hex'; readonly label: string; readonly component: string; readonly at: number; readonly value: number }
  /** Columna de una sonda en la tabla de verdad, de la fila 0 a la última (p. ej. «0110»). */
  | { readonly kind: 'truth-table'; readonly label: string; readonly component: string; readonly column: string }
  | { readonly kind: 'arduino'; readonly label: string; readonly steps: readonly ArduinoStep[] }
  | { readonly kind: 'plc'; readonly label: string; readonly steps: readonly PlcStep[] };

export interface CheckResult {
  readonly label: string;
  readonly ok: boolean;
  /** Qué se midió (o por qué no se pudo medir), en palabras para el alumno. */
  readonly detail: string;
}

/** Ejercicio con corrección automática: el alumno cambia el circuito o el programa. */
export interface Exercise {
  readonly id: string;
  readonly prompt: string;
  readonly hint: string;
  readonly checks: readonly Check[];
  /** Solución de referencia: aplicada al proyecto del tutorial, cumple `checks` (se comprueba en CI). */
  readonly solve: (project: Project) => Project;
}

export interface QuizQuestion {
  readonly question: string;
  readonly options: readonly string[];
  /** Índice de la opción correcta. */
  readonly answer: number;
  readonly explanation: string;
}

export interface ComponentNote {
  readonly name: string;
  readonly description: string;
}

export interface CommonError {
  readonly error: string;
  readonly fix: string;
}

/** Fragmento de código del tutorial (sketch Arduino o Texto Estructurado). */
export interface CodeSample {
  readonly language: 'arduino-cpp' | 'st';
  readonly text: string;
}

/**
 * Tutorial de la Academia. Los textos admiten un Markdown reducido: párrafos, listas,
 * **negrita**, *cursiva* y `código`.
 */
export interface Tutorial {
  /** Identificador estable (forma parte de la URL y del progreso guardado). */
  readonly id: string;
  readonly level: Level;
  /** Posición dentro del nivel, desde 1. */
  readonly order: number;
  readonly title: string;
  readonly summary: string;
  readonly objective: string;
  readonly materials: readonly string[];
  readonly components: readonly ComponentNote[];
  readonly steps: readonly string[];
  readonly code?: CodeSample;
  readonly expected: string;
  readonly commonErrors: readonly CommonError[];
  /** Circuito o programa listo para abrir en el simulador. */
  readonly project: Project;
  /** Resultado esperado del proyecto, verificado con los motores en CI. */
  readonly checks: readonly Check[];
  readonly exercises: readonly Exercise[];
  readonly quiz: readonly QuizQuestion[];
}

/** Nota mínima para aprobar la evaluación, en tanto por uno. */
export const PASS_SCORE = 0.7;

export interface QuizGrade {
  readonly correct: number;
  readonly total: number;
  readonly passed: boolean;
}

/** Corrige la evaluación: `answers[i]` es la opción elegida en la pregunta i (o null). */
export function gradeQuiz(quiz: readonly QuizQuestion[], answers: readonly (number | null)[]): QuizGrade {
  const correct = quiz.reduce((n, q, i) => n + (answers[i] === q.answer ? 1 : 0), 0);
  return { correct, total: quiz.length, passed: quiz.length > 0 && correct / quiz.length >= PASS_SCORE };
}
