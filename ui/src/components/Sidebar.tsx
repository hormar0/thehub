import React from 'react';
import { CalendarDays, ChartColumn, ChevronRight, Clock3, Command, Flag, Gauge, Hexagon, Layers, ListChecks, PanelLeftClose, PanelLeftOpen, PiggyBank, Settings, ShieldAlert, TriangleAlert, Users, Workflow } from 'lucide-react';
import { useHub } from '../store/HubContext';
import type { SavedView, ViewType } from '../types';
import { cn } from '../utils';
import { APP_VERSION, BUILD_MODE } from '../version';


const NAV: Array<{ label: string; icon: React.ElementType; view: ViewType }> = [
  { label: 'Program Overview', icon: Hexagon, view: 'home' },
  { label: 'Program roadmap', icon: CalendarDays, view: 'program' },
  { label: 'Projects', icon: Layers, view: 'projects' },
  { label: 'Work (register)', icon: ListChecks, view: 'work' },
  { label: 'Gates', icon: Flag, view: 'gates' },
  { label: 'Decisions & conditions', icon: Workflow, view: 'ledger' },
  { label: 'RAID', icon: TriangleAlert, view: 'raid' },
  { label: 'Time reporting', icon: Clock3, view: 'time' },
  { label: 'Expenses', icon: PiggyBank, view: 'expenses' },
  { label: 'Resources', icon: Users, view: 'resources' },
  { label: 'Readiness', icon: Gauge, view: 'readiness' },
  { label: 'Settings', icon: Settings, view: 'settings' },
  { label: 'Portfolio views (list/timeline/board)', icon: ChartColumn, view: 'list' },
  { label: 'Risk board', icon: ShieldAlert, view: 'risks' },
];

const SAVED_VIEWS: Array<{ label: string; icon: React.ElementType; value: SavedView }> = [
  { label: 'All Initiatives', icon: Layers, value: 'all' },
  { label: 'Needs Attention', icon: TriangleAlert, value: 'attention' },
  { label: 'Due This Month', icon: CalendarDays, value: 'thisMonth' },
  { label: 'My Owned Initiatives', icon: Users, value: 'mine' },
];

export default function Sidebar() {
  React.useEffect(() => { if (window.innerWidth < 1024 && !state.sidebarCollapsed) dispatch({ type: 'toggleSidebar' }); }, []);
  const { state, dispatch } = useHub();
  const collapsed = state.sidebarCollapsed;

  return (
    <aside
      className={cn(
        'glass-elevated m-2.5 flex shrink-0 flex-col rounded-[26px] sticky top-2.5 h-[calc(100dvh-1.25rem)]', collapsed ? '' : 'max-md:fixed max-md:left-2.5 max-md:top-2.5 max-md:z-50 max-md:w-64',
        collapsed ? 'w-[68px]' : 'w-60',
      )}
    >
      <div className="flex items-center gap-2"
                onClick={() => collapsed && dispatch({ type: 'toggleSidebar' })}
        title={collapsed ? 'Expand menu' : undefined}
        style={{ cursor: collapsed ? 'pointer' : undefined }}
      >
        <span className="flex h-[34px] w-[34px] items-center justify-center rounded-full text-[17px] font-bold text-white" style={{ background: 'linear-gradient(145deg,#F8D5CC 0%,#DF9B8F 48%,#B76E79 100%)', border: '1.5px solid rgba(255,240,236,0.85)', boxShadow: '0 8px 20px -4px rgba(183,110,121,0.45), inset 0 1.5px 1px rgba(255,255,255,0.78), inset 0 -2px 4px rgba(122,60,72,0.25)' }}>H</span>
        {!collapsed && (
          <div className="min-w-0 flex-1">
            <div className="truncate text-[15px] font-bold leading-tight text-slate-900">The Hub</div>
            <div className="truncate text-[11px] font-medium text-slate-400">The Milestone Hub</div>
          </div>
        )}
        <button onClick={() => dispatch({ type: 'toggleSidebar' })} title={collapsed ? 'Expand' : 'Collapse'} className="glass-recess rounded-full p-1.5 text-slate-500 hover:text-slate-900">
          {collapsed ? <PanelLeftOpen size={14} /> : <PanelLeftClose size={14} />}
        </button>
      </div>

      <div className={cn('px-3 pt-3', collapsed && 'px-2')}>
        <button
          onClick={() => window.dispatchEvent(new Event('hub:focus-search'))}
          className={cn(
            'flex w-full items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs text-slate-300 transition-colors hover:bg-white/10 hover:text-white',
            collapsed && 'justify-center px-0',
          )}
          title="Search (⌘K)"
        >
          <Command size={14} className="shrink-0" />
          {!collapsed && (
            <>
              <span className="flex-1 text-left">Quick search…</span>
              <kbd className="rounded border border-white/15 bg-white/5 px-1 py-0.5 text-[10px] font-semibold">⌘K</kbd>
            </>
          )}
        </button>
      </div>

      <nav className={cn('mt-4 px-3', collapsed && 'px-2')}>
        {!collapsed && (
          <div className="px-1 pb-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-400">Workspace</div>
        )}
        {NAV.map((item) => {
          const active = state.view === item.view;
          return (
            <button
              key={item.label}
              onClick={() => dispatch({ type: 'setView', view: item.view })}
              title={item.label}
              className={cn(
                'mb-0.5 flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium transition-colors',
                collapsed && 'justify-center px-0',
                active ? 'bg-champagne/15 text-slate-400' : 'text-slate-300 hover:bg-white/5 hover:text-white',
              )}
            >
              <item.icon size={16} className="shrink-0" />
              {!collapsed && <span className="truncate">{item.label}</span>}
            </button>
          );
        })}
      </nav>

      <div className={cn('mt-4 px-3', collapsed && 'px-2')}>
        {!collapsed && (
          <div className="px-1 pb-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-400">Saved Views</div>
        )}
        {SAVED_VIEWS.map((v) => {
          const active = state.savedView === v.value;
          return (
            <button
              key={v.value}
              onClick={() => dispatch({ type: 'setSavedView', value: v.value })}
              title={v.label}
              className={cn(
                'mb-0.5 flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] transition-colors',
                collapsed && 'justify-center px-0',
                active ? 'bg-white/10 text-white' : 'text-slate-400 hover:bg-white/5 hover:text-white',
              )}
            >
              <v.icon size={15} className="shrink-0" />
              {!collapsed && <span className="truncate">{v.label}</span>}
            </button>
          );
        })}
      </div>

      <div className="mt-auto border-t border-white/10 p-3">
        <div className={cn('flex gap-1', collapsed && 'flex-col')}>
          <button
            onClick={() => dispatch({ type: 'toggleSidebar' })}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className={cn(
              'flex items-center gap-2 rounded-lg px-3 py-2 text-slate-300 transition-colors hover:bg-white/10 hover:text-white',
              collapsed ? 'justify-center px-0' : 'flex-1',
            )}
          >
            {collapsed ? <ChevronRight size={16} /> : <PanelLeftClose size={16} />}
            {!collapsed && <span className="text-xs">Collapse</span>}
          </button>
          <button
            title="Workspace settings"
            className={cn(
              'flex items-center rounded-lg px-3 py-2 text-slate-300 transition-colors hover:bg-white/10 hover:text-white',
              collapsed ? 'justify-center px-0' : '',
            )}
          >
            <Settings size={16} />
          </button>
        </div>
        {!collapsed && (
          <div className="tabular mt-2 px-1 text-[10px] font-medium text-slate-500">
            v{APP_VERSION} · {BUILD_MODE}
          </div>
        )}
      </div>
    </aside>
  );
}
