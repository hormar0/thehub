import { useHub } from './store/HubContext';
import Sidebar from './components/Sidebar';
import TopBar from './components/TopBar';
import KpiLobby from './components/KpiLobby';
import ViewSwitcher from './components/ViewSwitcher';
import ListView from './components/views/ListView';
import TimelineView from './components/views/TimelineView';
import BoardView from './components/views/BoardView';
import DashboardView from './components/views/DashboardView';
import InitiativeDrawer from './components/InitiativeDrawer';
import NewInitiativeModal from './components/NewInitiativeModal';

export default function App() {
  const { state } = useHub();

  return (
    <div className="flex h-full overflow-hidden bg-canvas font-sans text-slate-800">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar />
        <main className="flex-1 overflow-y-auto px-5 py-5 lg:px-7">
          <div className="mx-auto max-w-[1400px]">
            <KpiLobby />
            <ViewSwitcher />
            {state.view === 'list' && <ListView />}
            {state.view === 'timeline' && <TimelineView />}
            {state.view === 'board' && <BoardView />}
            {state.view === 'dashboard' && <DashboardView />}
          </div>
        </main>
      </div>
      {state.selectedId && <InitiativeDrawer />}
      <NewInitiativeModal />
    </div>
  );
}
