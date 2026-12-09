import React from 'react';
import { CalendarDays, ChartColumn, ChevronDown, List, SquareKanban } from 'lucide-react';
import { useHub } from '../store/HubContext';
import type { SortKey, ViewType } from '../types';
import { cn } from '../utils';

const TABS: Array<{ key: ViewType; label: string; icon: React.ElementType }> = [
  { key: 'list', label: 'List', icon: List },
  { key: 'timeline', label: 'Timeline', icon: CalendarDays },
  { key: 'board', label: 'Board', icon: SquareKanban },
  { key: 'dashboard', label: 'Dashboard', icon: ChartColumn },
];

const SORTS: Array<[SortKey, string]> = [
  ['health', 'Health Status'],
  ['nextMilestone', 'Next Milestone Date'],
  ['progress', 'Progress %'],
  ['priority', 'Priority'],
];

export default function ViewSwitcher() {
  const { state, dispatch, filtered } = useHub();

  return (
    <div className="mt-5 flex flex-wrap items-center gap-3">
      <div className="inline-flex rounded-xl border border-line bg-card p-1 shadow-card">
        {TABS.map((tab) => {
          const active = state.view === tab.key;
          return (
            <button
              key={tab.key}
              onClick={() => dispatch({ type: 'setView', view: tab.key })}
              className={cn(
                'flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-[13px] font-semibold transition-colors',
                active ? 'bg-navy text-white shadow-card' : 'text-slate-500 hover:bg-slate-50 hover:text-navy',
              )}
            >
              <tab.icon size={15} />
              {tab.label}
            </button>
          );
        })}
      </div>

      <div className="ml-auto flex items-center gap-3">
        <span className="tabular text-xs font-medium text-slate-500">
          Showing <span className="font-bold text-navy">{filtered.length}</span> of {state.initiatives.length} initiatives
          {state.filters.kpi !== 'all' && (
            <button
              onClick={() => dispatch({ type: 'toggleKpi', status: state.filters.kpi })}
              className="ml-2 rounded-full border border-navy/20 bg-navy/5 px-2 py-0.5 text-[11px] font-semibold text-navy hover:bg-navy hover:text-white"
            >
              Clear filter ✕
            </button>
          )}
        </span>
        <div className="relative">
          <select
            value={state.sort}
            onChange={(e) => dispatch({ type: 'setSort', sort: e.target.value as SortKey })}
            className="appearance-none rounded-lg border border-line bg-card py-1.5 pl-3 pr-8 text-xs font-semibold text-slate-600 shadow-card outline-none hover:border-slate-300 focus:border-champagne"
          >
            {SORTS.map(([v, l]) => (
              <option key={v} value={v}>
                Sort: {l}
              </option>
            ))}
          </select>
          <ChevronDown size={13} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
        </div>
      </div>
    </div>
  );
}
