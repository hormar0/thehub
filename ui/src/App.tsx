import { lazy, Suspense, useEffect, useState } from 'react';
import { useHub } from './store/HubContext';
import { api, getToken } from './lib/api';
import { applyCachedPreferences, applyPreferences, watchSystemTheme, type Preferences } from './lib/preferences';
import Sidebar from './components/Sidebar';
import BreadcrumbBar from './components/BreadcrumbBar';
import Login from './components/Login';
import { ToastProvider } from './components/Dialog';
import ModuleView from './components/ModuleView';
import ProjectsView from './components/views/ProjectsView';
import DecisionsView from './components/views/DecisionsView';
import ProgramFlowView from './components/views/ProgramFlowView';
import TimeView from './components/views/TimeView';
import ResourcesView from './components/views/ResourcesView';
import StatusReportsView from './components/views/StatusReportsView';
import ProjectDashboardView from './components/views/ProjectDashboardView';
import ProgramRoadmapView from './components/views/ProgramRoadmapView';
import FilesView from './components/views/FilesView';
import ProgramDashboard from './components/views/ProgramDashboard';
import { LoadingState } from './components/ui';
import type { ViewType } from './types';

const AppStoreView = lazy(() => import('./components/views/AppStoreView'));
const SettingsView = lazy(() => import('./components/views/SettingsView'));

export default function App() {
  const { state, dispatch } = useHub();
  const [authed, setAuthed] = useState(() => Boolean(getToken()));

  useEffect(() => {
    applyCachedPreferences();
    return watchSystemTheme();
  }, []);

  useEffect(() => {
    const go = (event: Event) => dispatch({ type: 'setView', view: (event as CustomEvent<ViewType>).detail });
    const logout = () => {
      dispatch({ type: 'setView', view: 'home' });
      setAuthed(false);
    };
    window.addEventListener('hub:goto', go);
    window.addEventListener('hub:logout', logout);
    return () => {
      window.removeEventListener('hub:goto', go);
      window.removeEventListener('hub:logout', logout);
    };
  }, [dispatch]);

  useEffect(() => {
    if (!authed) return;
    let active = true;
    Promise.all([api<any>('/me'), api<Preferences>('/preferences')]).then(([me, preferences]) => {
      if (!active) return;
      dispatch({ type: 'setMe', me });
      applyPreferences(preferences);
    }).catch(() => {});
    const changed = () => {
      api<Preferences>('/preferences').then(preferences => { if (active) applyPreferences(preferences); }).catch(() => {});
    };
    window.addEventListener('hub:preferences-changed', changed);
    return () => {
      active = false;
      window.removeEventListener('hub:preferences-changed', changed);
    };
  }, [authed, dispatch]);

  return (
    <ToastProvider>
      {!authed ? <Login onLogin={() => { dispatch({ type: 'setView', view: 'home' }); setAuthed(true); }} /> : (
        <div className="flex h-dvh w-full max-w-full overflow-hidden bg-transparent font-sans">
          <Sidebar />
          <div className="flex min-w-0 flex-1 flex-col">
            <main className="min-w-0 flex-1 overflow-y-auto overflow-x-hidden px-3 py-3 sm:px-5 sm:py-5 lg:px-7">
              <div className="mx-auto w-full max-w-[1600px]">
                <BreadcrumbBar key={`${state.view}:${state.activeProjectId || ''}`} />
                {state.view === 'time' && <TimeView />}
                {state.view === 'resources' && <ResourcesView />}
                {state.view === 'status_reports' && <StatusReportsView />}
                {state.view === 'project_dashboard' && <ProjectDashboardView projectId={state.activeProjectId} />}
                {state.view === 'roadmap' && <ProgramRoadmapView />}
                {state.view === 'app_store' && <Suspense fallback={<LoadingState label="Loading App Store…" />}><AppStoreView /></Suspense>}
                {state.view === 'files' && <FilesView />}
                {state.view === 'home' && <ProgramDashboard />}
                {state.view === 'program' && <ProgramFlowView />}
                {state.view === 'projects' && <ProjectsView />}
                {state.view === 'work' && <ModuleView endpoint="/deliverables" title="Work register" columns={[{ key: 'id', label: 'ID' }, { key: 'title', label: 'Title' }, { key: 'state', label: 'State' }, { key: 'owner', label: 'Owner' }, { key: 'due_date', label: 'Due' }]} />}
                {state.view === 'gates' && <ModuleView endpoint="/gates" title="Gates" columns={[{ key: 'id', label: 'Gate' }, { key: 'name', label: 'Name' }, { key: 'scheduled_date', label: 'Date' }, { key: 'status', label: 'Status' }, { key: 'chair', label: 'Chair' }]} />}
                {state.view === 'ledger' && <DecisionsView />}
                {state.view === 'raid' && <ModuleView endpoint="/raid" title="RAID" columns={[{ key: 'id', label: 'ID' }, { key: 'type', label: 'Type' }, { key: 'title', label: 'Title' }, { key: 'severity', label: 'Severity' }, { key: 'status', label: 'Status' }]} />}
                {state.view === 'expenses' && <ModuleView endpoint="/expenses" title="Expenses" columns={[{ key: 'id', label: 'ID' }, { key: 'date', label: 'Date' }, { key: 'project_id', label: 'Project' }, { key: 'category', label: 'Category' }, { key: 'amount', label: 'Amount' }, { key: 'description', label: 'Description' }]} />}
                {state.view === 'readiness' && <ModuleView endpoint="/readiness" title="Readiness" columns={[{ key: 'gate_id', label: 'Gate' }, { key: 'score', label: 'Score' }, { key: 'band', label: 'Band' }, { key: 'outcome', label: 'Outcome' }]} />}
                {state.view === 'settings' && <Suspense fallback={<LoadingState label="Loading Settings…" />}><SettingsView /></Suspense>}
              </div>
            </main>
          </div>
        </div>
      )}
    </ToastProvider>
  );
}
