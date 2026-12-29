import { useEffect, useState } from 'react';
import { useHub } from './store/HubContext';
import { api, getToken } from './lib/api';
import Sidebar from './components/Sidebar';
import Login from './components/Login';
import { ToastProvider } from './components/Dialog';
import TopBar from './components/TopBar';
import KpiLobby from './components/KpiLobby';
import ViewSwitcher from './components/ViewSwitcher';
import ListView from './components/views/ListView';
import TimelineView from './components/views/TimelineView';
import BoardView from './components/views/BoardView';
import DashboardView from './components/views/DashboardView';
import ProgramDashboard from './components/views/ProgramDashboard';
import RisksView from './components/views/RisksView';
import ModuleView from './components/ModuleView';
import ProjectsView from './components/views/ProjectsView';
import SettingsView from './components/views/SettingsView';
import DecisionsView from './components/views/DecisionsView';
import ProgramFlowView from './components/views/ProgramFlowView';
import TimeView from './components/views/TimeView';
import ResourcesView from './components/views/ResourcesView';
import StatusReportsView from './components/views/StatusReportsView';
import ProjectDashboardView from './components/views/ProjectDashboardView';
import ProgramRoadmapView from './components/views/ProgramRoadmapView';
import AppStoreView from './components/views/AppStoreView';
import InitiativeDrawer from './components/InitiativeDrawer';
import NewInitiativeModal from './components/NewInitiativeModal';
import RiskModal from './components/RiskModal';

const PORTFOLIO_VIEWS = new Set(['list', 'timeline', 'board', 'dashboard']);

export default function App() {
  useEffect(() => { document.documentElement.setAttribute('data-theme', localStorage.getItem('hub_theme') || 'light-glass'); }, []);
  useEffect(() => {
    const h = (e: Event) => dispatch({ type: 'setView', view: (e as CustomEvent).detail as any });
    window.addEventListener('hub:goto', h);
    return () => window.removeEventListener('hub:goto', h);
  }, []);
  const { state } = useHub();
  const [authed, setAuthed] = useState(!!getToken());
  const { dispatch } = useHub();
  useEffect(() => { api<any>('/me').then((m: any) => dispatch({ type: 'setMe', me: m })).catch(() => {}); }, []);
  if (!authed) return <Login onLogin={() => { dispatch({ type: 'setView', view: 'home' }); setAuthed(true); }} />;
  const isPortfolioView = PORTFOLIO_VIEWS.has(state.view);

  return (
    <ToastProvider>
    <div className="flex h-full overflow-hidden bg-transparent font-sans">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        {isPortfolioView && <TopBar />}
        <main className="flex-1 overflow-y-auto px-5 py-5 lg:px-7">
          <div className="mx-auto max-w-[1400px]">
            {isPortfolioView && (
              <>
                <KpiLobby />
                <ViewSwitcher />
              </>
            )}
            {state.view === 'list' && <ListView />}
            {state.view === 'timeline' && <TimelineView />}
            {state.view === 'board' && <BoardView />}
            {state.view === 'dashboard' && <DashboardView />}
            {state.view === 'risks' && <RisksView />}
            {state.view === 'time' && <TimeView />}
            {state.view === 'resources' && <ResourcesView />}
            {state.view === 'status_reports' && <StatusReportsView />}
            {state.view === 'project_dashboard' && <ProjectDashboardView projectId={state.activeProjectId} />}
            {state.view === 'roadmap' && <ProgramRoadmapView />}
            {state.view === 'app_store' && <AppStoreView />}
            {state.view === 'home' && <ProgramDashboard />}
            {state.view === 'program' && <ProgramFlowView />}
            {state.view === 'projects' && <ProjectsView />}
            {state.view === 'work' && <ModuleView endpoint="/deliverables" title="Work register" columns={[{key:'id',label:'ID'},{key:'title',label:'Title'},{key:'state',label:'State'},{key:'owner',label:'Owner'},{key:'due_date',label:'Due'}]} />}
            {state.view === 'gates' && <ModuleView endpoint="/gates" title="Gates" columns={[{key:'id',label:'Gate'},{key:'name',label:'Name'},{key:'scheduled_date',label:'Date'},{key:'status',label:'Status'},{key:'chair',label:'Chair'}]} />}
            {state.view === 'ledger' && <DecisionsView />}
            {state.view === 'raid' && <ModuleView endpoint="/raid" title="RAID" columns={[{key:'id',label:'ID'},{key:'type',label:'Type'},{key:'title',label:'Title'},{key:'severity',label:'Severity'},{key:'status',label:'Status'}]} />}
            {state.view === 'expenses' && <ModuleView endpoint="/expenses" title="Expenses" columns={[{key:'id',label:'ID'},{key:'date',label:'Date'},{key:'project_id',label:'Project'},{key:'category',label:'Category'},{key:'amount',label:'Amount'},{key:'description',label:'Description'}]} />}
            {state.view === 'readiness' && <ModuleView endpoint="/readiness" title="Readiness" columns={[{key:'gate_id',label:'Gate'},{key:'score',label:'Score'},{key:'band',label:'Band'},{key:'outcome',label:'Outcome'}]} />}
            {state.view === 'settings' && <SettingsView />}
          </div>
        </main>
      </div>
      {state.selectedId && <InitiativeDrawer />}
      <NewInitiativeModal />
      <RiskModal />
    </div>
    </ToastProvider>
  );
}