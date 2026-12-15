import { lazy, Suspense } from 'react';
import { Dashboard } from '../modules/dashboard/Dashboard';
import { useRoute } from './router';

// El editor (Konva) se carga aparte para que el panel principal abra rápido.
const EditorPage = lazy(() => import('../modules/editor/EditorPage').then((m) => ({ default: m.EditorPage })));

export function App() {
  const route = useRoute();
  if (route.page === 'editor') {
    return (
      <Suspense fallback={<p className="p-8 text-slate-600">Cargando editor…</p>}>
        <EditorPage key={route.projectId} projectId={route.projectId} />
      </Suspense>
    );
  }
  return <Dashboard />;
}
