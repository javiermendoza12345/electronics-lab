import { lazy, Suspense } from 'react';
import { Dashboard } from '../modules/dashboard/Dashboard';
import { useRoute } from './router';
import { UpdateBanner } from './UpdateBanner';

// El editor (Konva) y la Academia se cargan aparte para que el panel principal abra rápido.
const EditorPage = lazy(() => import('../modules/editor/EditorPage').then((m) => ({ default: m.EditorPage })));
const AcademyPage = lazy(() => import('../modules/academy/AcademyPage').then((m) => ({ default: m.AcademyPage })));
const SharedProject = lazy(() => import('../modules/dashboard/SharedProject').then((m) => ({ default: m.SharedProject })));
const TutorialPage = lazy(() => import('../modules/academy/TutorialPage').then((m) => ({ default: m.TutorialPage })));

const loading = (what: string) => <p className="p-8 text-slate-600">Cargando {what}…</p>;

export function App() {
  return (
    <>
      <Page />
      <UpdateBanner />
    </>
  );
}

function Page() {
  const route = useRoute();
  if (route.page === 'editor') {
    return (
      <Suspense fallback={loading('editor')}>
        <EditorPage key={route.projectId} projectId={route.projectId} />
      </Suspense>
    );
  }
  if (route.page === 'academy') {
    return (
      <Suspense fallback={loading('la Academia')}>
        <AcademyPage />
      </Suspense>
    );
  }
  if (route.page === 'tutorial') {
    return (
      <Suspense fallback={loading('el tutorial')}>
        <TutorialPage key={route.tutorialId} tutorialId={route.tutorialId} />
      </Suspense>
    );
  }
  if (route.page === 'shared') {
    return (
      <Suspense fallback={loading('el circuito compartido')}>
        <SharedProject payload={route.payload} />
      </Suspense>
    );
  }
  return <Dashboard />;
}
