import { lazy, Suspense, useEffect } from 'react';
import { Dashboard } from '../modules/dashboard/Dashboard';
import { useRoute } from './router';
import { openTab, restoreTabs, useTabs } from './tabs';
import { ExamWatcher } from '../modules/teacher/ExamClock';
import { DesktopUpdateBanner } from './DesktopUpdateBanner';
import { UpdateBanner } from './UpdateBanner';
import { Workspace } from './Workspace';
import { t } from './i18n';

// La Academia y los enlaces compartidos se cargan aparte para que el panel principal abra rápido.
// El editor (Konva) también: el área de pestañas lo importa solo al abrir un proyecto.
const AcademyPage = lazy(() => import('../modules/academy/AcademyPage').then((m) => ({ default: m.AcademyPage })));
const SharedProject = lazy(() => import('../modules/dashboard/SharedProject').then((m) => ({ default: m.SharedProject })));
const PracticePage = lazy(() => import('../modules/practice/PracticePage').then((m) => ({ default: m.PracticePage })));
const PracticeDetail = lazy(() => import('../modules/practice/PracticeDetail').then((m) => ({ default: m.PracticeDetail })));
const CalculatorsPage = lazy(() => import('../modules/tools/CalculatorsPage').then((m) => ({ default: m.CalculatorsPage })));
const ChallengePage = lazy(() => import('../modules/practice/ChallengePage').then((m) => ({ default: m.ChallengePage })));
const TeacherPage = lazy(() => import('../modules/teacher/TeacherPage').then((m) => ({ default: m.TeacherPage })));
const TaskPage = lazy(() => import('../modules/teacher/TaskPage').then((m) => ({ default: m.TaskPage })));
const SubmissionPage = lazy(() => import('../modules/teacher/SubmissionPage').then((m) => ({ default: m.SubmissionPage })));
const JoinPage = lazy(() => import('../modules/collab/JoinPage').then((m) => ({ default: m.JoinPage })));
const GalleryPage = lazy(() => import('../modules/gallery/GalleryPage').then((m) => ({ default: m.GalleryPage })));
const CollectionPage = lazy(() => import('../modules/gallery/CollectionPage').then((m) => ({ default: m.CollectionPage })));
const SharePage = lazy(() => import('../modules/gallery/SharePage').then((m) => ({ default: m.SharePage })));
const TutorialPage = lazy(() => import('../modules/academy/TutorialPage').then((m) => ({ default: m.TutorialPage })));

const loading = (what: string) => <p className="p-8 text-slate-600">{t('Cargando')} {what}…</p>;

restoreTabs();

export function App() {
  const route = useRoute();
  const tabs = useTabs();
  const activeId = route.page === 'editor' ? route.projectId : null;
  useEffect(() => {
    if (activeId) openTab(activeId);
  }, [activeId]);
  // Los editores abiertos siguen montados (ocultos) al ir al panel o a la Academia.
  const workspace = activeId !== null || tabs.length > 0;
  return (
    <>
      {workspace ? <Workspace activeId={activeId} /> : null}
      {activeId === null ? <Page /> : null}
      <ExamWatcher />
      <UpdateBanner />
      <DesktopUpdateBanner />
    </>
  );
}

function Page() {
  const route = useRoute();
  if (route.page === 'academy') {
    return (
      <Suspense fallback={loading(t('la Academia'))}>
        <AcademyPage />
      </Suspense>
    );
  }
  if (route.page === 'tutorial') {
    return (
      <Suspense fallback={loading(t('el tutorial'))}>
        <TutorialPage key={route.tutorialId} tutorialId={route.tutorialId} />
      </Suspense>
    );
  }
  if (route.page === 'practice') {
    return (
      <Suspense fallback={loading(t('las prácticas'))}>
        <PracticePage />
      </Suspense>
    );
  }
  if (route.page === 'practice-detail') {
    return (
      <Suspense fallback={loading(t('el proyecto de práctica'))}>
        <PracticeDetail key={route.practiceId} practiceId={route.practiceId} />
      </Suspense>
    );
  }
  if (route.page === 'challenge') {
    return (
      <Suspense fallback={loading(t('el reto'))}>
        <ChallengePage key={route.challengeId} challengeId={route.challengeId} />
      </Suspense>
    );
  }
  if (route.page === 'teacher') {
    return (
      <Suspense fallback={loading(t('el modo profesor'))}>
        <TeacherPage />
      </Suspense>
    );
  }
  if (route.page === 'task') {
    return (
      <Suspense fallback={loading(t('la tarea'))}>
        <TaskPage key={route.payload} payload={route.payload} />
      </Suspense>
    );
  }
  if (route.page === 'submission') {
    return (
      <Suspense fallback={loading(t('la entrega'))}>
        <SubmissionPage key={route.payload} payload={route.payload} />
      </Suspense>
    );
  }
  if (route.page === 'calculators') {
    return (
      <Suspense fallback={loading(t('las calculadoras'))}>
        <CalculatorsPage />
      </Suspense>
    );
  }
  if (route.page === 'shared') {
    return (
      <Suspense fallback={loading(t('el circuito compartido'))}>
        <SharedProject payload={route.payload} />
      </Suspense>
    );
  }
  if (route.page === 'join') {
    return (
      <Suspense fallback={loading(t('la invitación'))}>
        <JoinPage key={route.payload} payload={route.payload} />
      </Suspense>
    );
  }
  if (route.page === 'gallery') {
    return (
      <Suspense fallback={loading(t('la galería'))}>
        <GalleryPage />
      </Suspense>
    );
  }
  if (route.page === 'collection') {
    return (
      <Suspense fallback={loading(t('la colección'))}>
        <CollectionPage key={route.payload} payload={route.payload} />
      </Suspense>
    );
  }
  if (route.page === 'gallery-share') {
    return (
      <Suspense fallback={loading(t('la galería'))}>
        <SharePage key={route.projectId ?? ''} projectId={route.projectId} />
      </Suspense>
    );
  }
  return <Dashboard />;
}
