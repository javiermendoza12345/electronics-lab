import { EngineSelfTest } from './EngineSelfTest';

export function App() {
  return (
    <main className="mx-auto max-w-3xl space-y-6 p-8">
      <header>
        <h1 className="text-2xl font-bold">Electronics Lab</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Fase 1: arquitectura. El editor de circuitos llega en la Fase 2.
        </p>
      </header>
      <EngineSelfTest />
    </main>
  );
}
