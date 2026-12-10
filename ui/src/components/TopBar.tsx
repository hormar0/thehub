import { useRef } from 'react';
import { ChevronDown, Plus, Search } from 'lucide-react';
import { useHub } from '../store/HubContext';
import { inputCls, useFocusSearch } from './ui';
import { cn } from '../utils';

const selectCls =
  'appearance-none rounded-lg border border-line bg-white pl-3 pr-8 py-2 text-[13px] font-medium text-slate-700 outline-none transition-colors hover:border-slate-300 focus:border-champagne focus:ring-2 focus:ring-champagne/30';

function Select({
  value,
  onChange,
  options,
  width,
}: {
  value: string;
  onChange: (v: string) => void;
  options: Array<[string, string]>;
  width?: string;
}) {
  return (
    <div className="relative" style={width ? { width } : undefined}>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={cn(selectCls, 'w-full')}>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
      <ChevronDown size={14} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
    </div>
  );
}

export default function TopBar() {
  const { state, dispatch, workstreams, owners, portfolios } = useHub();
  const searchRef = useRef<HTMLInputElement>(null);
  useFocusSearch(searchRef);

  return (
    <header className="z-30 flex h-[64px] shrink-0 flex-wrap items-center gap-3 border-b border-line bg-card px-5 py-2">
      <div className="mr-1 min-w-0">
        <div className="truncate text-[15px] font-bold text-navy">Portfolio Hub</div>
        <div className="truncate text-[11px] font-medium text-slate-400">The Milestone Hub · Project & Milestone Portfolio</div>
      </div>

      <Select
        value={state.filters.portfolio}
        onChange={(v) => dispatch({ type: 'setFilter', key: 'portfolio', value: v })}
        options={[['all', 'All Portfolios'], ...portfolios.map((p) => [p, p] as [string, string])]}
        width="180px"
      />

      <div className="relative min-w-[180px] flex-1 sm:max-w-xs">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          ref={searchRef}
          value={state.filters.search}
          onChange={(e) => dispatch({ type: 'setFilter', key: 'search', value: e.target.value })}
          placeholder="Search initiatives, milestones, owners…"
          className={cn(inputCls, 'pl-9')}
        />
      </div>

      <div className="ml-auto flex flex-wrap items-center gap-2">
        <Select
          value={state.filters.workstream}
          onChange={(v) => dispatch({ type: 'setFilter', key: 'workstream', value: v })}
          options={[['all', 'All Workstreams'], ...workstreams.map((w) => [w, w] as [string, string])]}
        />
        <Select
          value={state.filters.priority}
          onChange={(v) => dispatch({ type: 'setFilter', key: 'priority', value: v })}
          options={[
            ['all', 'All Priorities'],
            ['critical', 'Critical'],
            ['high', 'High'],
            ['medium', 'Medium'],
            ['low', 'Low'],
          ]}
        />
        <Select
          value={state.filters.owner}
          onChange={(v) => dispatch({ type: 'setFilter', key: 'owner', value: v })}
          options={[['all', 'All Owners'], ...owners.map((o) => [o, o] as [string, string])]}
        />
        <button
          onClick={() => dispatch({ type: 'openModal' })}
          className="inline-flex items-center gap-1.5 rounded-lg bg-navy px-3.5 py-2 text-[13px] font-semibold text-white shadow-card transition-all hover:bg-navy-deep hover:shadow-hover"
        >
          <Plus size={15} strokeWidth={2.5} />
          New Milestone / Initiative
        </button>
      </div>
    <a href="/classic" className="ml-2 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-500 hover:bg-slate-50">Classic UI</a>
</header>
  );
}
