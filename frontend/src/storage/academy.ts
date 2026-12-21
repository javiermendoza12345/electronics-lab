import type { Project } from '@elab/schema';
import type { ElabDatabase, TutorialProgress } from './db';
import type { ProjectRepository } from './projects';

export type { TutorialProgress } from './db';

const EMPTY = (tutorialId: string, now: string): TutorialProgress => ({ tutorialId, exercises: [], updatedAt: now });

/** Progreso de la Academia en IndexedDB: copia de trabajo, ejercicios y evaluación. */
export class AcademyRepository {
  readonly #db: ElabDatabase;
  readonly #projects: ProjectRepository;
  readonly #now: () => Date;

  constructor(db: ElabDatabase, projects: ProjectRepository, now: () => Date = () => new Date()) {
    this.#db = db;
    this.#projects = projects;
    this.#now = now;
  }

  async all(): Promise<Map<string, TutorialProgress>> {
    const rows = await this.#db.academy.toArray();
    return new Map(rows.map((r) => [r.tutorialId, r]));
  }

  async get(tutorialId: string): Promise<TutorialProgress> {
    return (await this.#db.academy.get(tutorialId)) ?? EMPTY(tutorialId, this.#now().toISOString());
  }

  /**
   * Proyecto de trabajo del alumno para un tutorial: el que ya abrió si sigue existiendo,
   * o una copia nueva del proyecto del tutorial (`fresh` fuerza empezar de cero).
   */
  async workingProject(tutorialId: string, template: Project, fresh = false): Promise<Project> {
    const progress = await this.get(tutorialId);
    if (!fresh && progress.projectId) {
      const loaded = await this.#projects.load(progress.projectId);
      if (loaded.ok) return loaded.project;
    }
    const project = await this.#projects.createFrom(template);
    await this.#put({ ...progress, projectId: project.id });
    return project;
  }

  /** Copia de trabajo guardada, o null si el alumno aún no la abrió o la borró. */
  async savedProject(tutorialId: string): Promise<Project | null> {
    const { projectId } = await this.get(tutorialId);
    if (!projectId) return null;
    const loaded = await this.#projects.load(projectId);
    return loaded.ok ? loaded.project : null;
  }

  /** Congela la copia de trabajo de un examen: lo que se edite después ya no cuenta. */
  async freeze(key: string): Promise<void> {
    const progress = await this.get(key);
    if (progress.frozen) return;
    const project = await this.savedProject(key);
    if (project) await this.#put({ ...progress, frozen: project });
  }

  async markExercise(tutorialId: string, exerciseId: string): Promise<TutorialProgress> {
    const progress = await this.get(tutorialId);
    const next = progress.exercises.includes(exerciseId) ? progress : { ...progress, exercises: [...progress.exercises, exerciseId] };
    await this.#put(next);
    return next;
  }

  /** Marca como completado (una práctica o un reto); conserva la primera fecha. */
  async markCompleted(key: string): Promise<TutorialProgress> {
    const progress = await this.get(key);
    if (progress.completedAt) return progress;
    const next = { ...progress, completedAt: this.#now().toISOString() };
    await this.#put(next);
    return next;
  }

  /** Claves completadas que empiezan por `prefix` (sin el prefijo): p. ej. `practica:`. */
  async completed(prefix: string): Promise<Set<string>> {
    const rows = await this.#db.academy.where('tutorialId').startsWith(prefix).toArray();
    return new Set(rows.filter((r) => r.completedAt).map((r) => r.tutorialId.slice(prefix.length)));
  }

  /** Guarda la evaluación si mejora la mejor nota anterior. */
  async saveQuiz(tutorialId: string, quiz: NonNullable<TutorialProgress['quiz']>): Promise<TutorialProgress> {
    const progress = await this.get(tutorialId);
    const better = !progress.quiz || quiz.correct / quiz.total > progress.quiz.correct / progress.quiz.total;
    const next = better ? { ...progress, quiz } : progress;
    await this.#put(next);
    return next;
  }

  async #put(progress: TutorialProgress): Promise<void> {
    await this.#db.academy.put({ ...progress, updatedAt: this.#now().toISOString() });
  }
}
