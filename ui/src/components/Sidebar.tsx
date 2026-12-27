import React, { useState } from 'react';
import { CalendarDays, ChartColumn, ChevronRight, Clock3, Command, Flag, Gauge, Hexagon, Layers, ListChecks, PanelLeftClose, PiggyBank, Settings, ShieldAlert, TriangleAlert, Users, Workflow } from 'lucide-react';
import { useHub } from '../store/HubContext';
import { Moon, Sun } from 'lucide-react';
import type { SavedView, ViewType } from '../types';
import { cn } from '../utils';
import { APP_VERSION, BUILD_MODE } from '../version';


const NAV: Array<{ label: string; icon: React.ElementType; view: ViewType }> = [
  { label: 'The Hub (home)', icon: Hexagon, view: 'home' },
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

function ThemeToggle() {
  const [t, setT] = useState(() => localStorage.getItem('hub_theme') || 'light-glass');
  const flip = () => {
    const n = t === 'light-glass' ? 'ocean-glass' : 'light-glass';
    setT(n); localStorage.setItem('hub_theme', n); document.documentElement.setAttribute('data-theme', n);
  };
  return <button onClick={flip} title="Toggle liquid glass theme" className="rounded-lg border border-white/20 p-2 text-white/80 hover:bg-white/10">{t === 'light-glass' ? <Moon size={15} /> : <Sun size={15} />}</button>;
}

export default function Sidebar() {
  const { state, dispatch } = useHub();
  const collapsed = state.sidebarCollapsed;

  return (
    <aside
      className={cn(
        'flex h-full shrink-0 flex-col bg-navy text-white transition-all duration-200',
        collapsed ? 'w-[68px]' : 'w-60',
      )}
    >
      <div
        className={cn('flex items-center gap-2.5 border-b border-white/10 px-4', collapsed ? 'justify-center py-4' : 'py-4')}
        onClick={() => collapsed && dispatch({ type: 'toggleSidebar' })}
        title={collapsed ? 'Expand menu' : undefined}
        style={{ cursor: collapsed ? 'pointer' : undefined }}
      >
        <span className="flex h-[34px] w-[34px] items-center justify-center rounded-full border border-[#C5A059]/60 bg-[#C5A059]/20 text-[17px] font-bold text-[#C5A059]">H</span>
        {!collapsed && (
          <div className="min-w-0">
            <div className="truncate text-[15px] font-bold leading-tight">The Hub</div>
            <div className="truncate text-[11px] font-medium text-champagne">The Milestone Hub</div>
          </div>
        )}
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
                active ? 'bg-champagne/15 text-champagne' : 'text-slate-300 hover:bg-white/5 hover:text-white',
              )}
            >
              <item.icon size={16} className="shrink-0" />
              {!collapsed && <span className="truncate">{item.label}</span>}
            </button>
          );
        })}
      </nav>
      <div className="mt-auto p-3"><ThemeToggle /></div>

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
