import React, { useEffect, useState } from 'react';
import { Bug, CalendarDays, ChartColumn, ChevronRight, Clock3, Command, Hexagon, Layers, Milestone, PanelLeftClose, Settings, ShieldAlert, TriangleAlert, Users } from 'lucide-react';
import { useHub } from '../store/HubContext';
import type { SavedView, ViewType } from '../types';
import { cn } from '../utils';
import { getErrorLog, subscribeErrorLog } from '../lib/errorLog';
import { APP_VERSION, BUILD_MODE } from '../version';

function LogoMark({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 34 34" fill="none" aria-hidden>
      <rect width="34" height="34" rx="8" fill="#08162E" />
      <circle cx="17" cy="17" r="10.5" stroke="#C5A059" strokeOpacity="0.45" strokeWidth="1.4" strokeDasharray="3 3" />
      <path d="M17 8.5l6 8.5-6 8.5-6-8.5z" fill="#C5A059" />
      <circle cx="17" cy="17" r="2.1" fill="#FFFFFF" />
    </svg>
  );
}

const NAV: Array<{ label: string; icon: React.ElementType; view: ViewType }> = [
  { label: 'Portfolio Hub', icon: Hexagon, view: 'list' },
  { label: 'Milestone Tracker', icon: Milestone, view: 'timeline' },
  { label: 'Risk Board', icon: ShieldAlert, view: 'risks' },
  { label: 'Time Reporting', icon: Clock3, view: 'time' },
  { label: 'Executive Dashboard', icon: ChartColumn, view: 'dashboard' },
];

const SAVED_VIEWS: Array<{ label: string; icon: React.ElementType; value: SavedView }> = [
  { label: 'All Initiatives', icon: Layers, value: 'all' },
  { label: 'Needs Attention', icon: TriangleAlert, value: 'attention' },
  { label: 'Due This Month', icon: CalendarDays, value: 'thisMonth' },
  { label: 'My Owned Initiatives', icon: Users, value: 'mine' },
];

export default function Sidebar() {
  const { state, dispatch } = useHub();
  const collapsed = state.sidebarCollapsed;
  const [errorCount, setErrorCount] = useState(() => getErrorLog().length);

  useEffect(() => subscribeErrorLog(() => setErrorCount(getErrorLog().length)), []);

  return (
    <aside
      className={cn(
        'flex h-full shrink-0 flex-col bg-navy text-white transition-all duration-200',
        collapsed ? 'w-[68px]' : 'w-60',
      )}
    >
      <div className={cn('flex items-center gap-2.5 border-b border-white/10 px-4', collapsed ? 'justify-center py-4' : 'py-4')}>
        <LogoMark />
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
          <button
            onClick={() => dispatch({ type: 'openErrorLog' })}
            title={`Error log (${errorCount} entries)`}
            className={cn(
              'relative flex items-center rounded-lg px-3 py-2 text-slate-300 transition-colors hover:bg-white/10 hover:text-white',
              collapsed ? 'justify-center px-0' : '',
            )}
          >
            <Bug size={16} />
            {errorCount > 0 && (
              <span className="tabular absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#EF4444] px-1 text-[9px] font-bold text-white">
                {errorCount > 99 ? '99+' : errorCount}
              </span>
            )}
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
