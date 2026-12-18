import { useState } from 'react';
import { useHub } from './store/HubContext';
import { getToken } from './lib/api';
import Sidebar from './components/Sidebar';
import Login from './components/Login';
import TopBar from './components/TopBar';
import KpiLobby from './components/KpiLobby';
import ViewSwitcher from './components/ViewSwitcher';
import ListView from './components/views/ListView';
import TimelineView from './components/views/TimelineView';
import BoardView from './components/views/BoardView';
import DashboardView from './components/views/DashboardView';
import RisksView from './components/views/RisksView';
import ModuleView from './components/ModuleView';
import ProgramsSettings from './components/views/ProgramsSettings';
import ProjectsView from './components/views/ProjectsView';
import MailSettings from './components/views/MailSettings';
import RoadmapView from './components/views/RoadmapView';
import TimeView from './components/views/TimeView';
import InitiativeDrawer from './components/InitiativeDrawer';
import NewInitiativeModal from './components/NewInitiativeModal';
import RiskModal from './components/RiskModal';

const PORTFOLIO_VIEWS = new Set(['list', 'timeline', 'board', 'dashboard']);

export default function App() {
  const { state } = useHub();
  const [authed, setAuthed] = useState(!!getToken());
  if (!authed) return <Login onLogin={() => setAuthed(true)} />;
  const isPortfolioView = PORTFOLIO_VIEWS.has(state.view);

  return (
    <div className="flex h-full overflow-hidden bg-canvas font-sans text-slate-800">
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
            {state.view === 'home' && <ModuleView endpoint="/dashboard" title="The Hub — program overview" columns={[{key:'counts',label:'KPIs'}]} />}
            {state.view === 'program' && <RoadmapView />}
            {state.view === 'projects' && <ProjectsView />}
            {state.view === 'work' && <ModuleView endpoint="/deliverables" title="Work register" columns={[{key:'id',label:'ID'},{key:'title',label:'Title'},{key:'state',label:'State'},{key:'owner',label:'Owner'},{key:'due_date',label:'Due'}]} />}
            {state.view === 'gates' && <ModuleView endpoint="/gates" title="Gates" columns={[{key:'id',label:'Gate'},{key:'name',label:'Name'},{key:'scheduled_date',label:'Date'},{key:'status',label:'Status'},{key:'chair',label:'Chair'}]} />}
            {state.view === 'ledger' && <ModuleView endpoint="/ledger" title="Decisions & conditions" columns={[{key:'id',label:'ID'},{key:'title',label:'Title'},{key:'status',label:'Status'},{key:'owner',label:'Owner'}]} />}
            {state.view === 'raid' && <ModuleView endpoint="/raid" title="RAID" columns={[{key:'id',label:'ID'},{key:'type',label:'Type'},{key:'title',label:'Title'},{key:'severity',label:'Severity'},{key:'status',label:'Status'}]} />}
            {state.view === 'expenses' && <ModuleView endpoint="/expenses" title="Expenses" columns={[{key:'id',label:'ID'},{key:'date',label:'Date'},{key:'project_id',label:'Project'},{key:'category',label:'Category'},{key:'amount',label:'Amount'},{key:'description',label:'Description'}]} />}
            {state.view === 'readiness' && <ModuleView endpoint="/readiness" title="Readiness" columns={[{key:'gate_id',label:'Gate'},{key:'score',label:'Score'},{key:'band',label:'Band'},{key:'outcome',label:'Outcome'}]} />}
            {state.view === 'settings' && <><MailSettings /><h2 className='mb-3 text-lg font-bold text-navy'>Settings</h2><ProgramsSettings /><ModuleView endpoint='/settings' title='App settings' columns={[{key:'key',label:'Key'},{key:'value',label:'Value'}]} /></>}
          </div>
        </main>
      </div>
      {state.selectedId && <InitiativeDrawer />}
      <NewInitiativeModal />
      <RiskModal />
    </div>
  );
}
