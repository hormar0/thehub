import { useEffect, useState } from 'react';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import { useHub } from '../store/HubContext';
import type { ViewType } from '../types';
import { cn } from '../utils';

export type BreadcrumbItem = {
  label: string;
  view?: ViewType;
  onClick?: () => void;
};

export type BreadcrumbTrail = {
  items: BreadcrumbItem[];
  backLabel?: string;
  onBack?: () => void;
};

export function publishBreadcrumb(trail: BreadcrumbTrail | null) {
  window.dispatchEvent(new CustomEvent<BreadcrumbTrail | null>('hub:breadcrumb', { detail: trail }));
}

const VIEW_LABELS: Record<ViewType, string> = {
  home: 'Program Overview',
  roadmap: 'Program Roadmap',
  program: 'Program Kanban',
  projects: 'Projects',
  work: 'Deliverables',
  gates: 'Gates',
  time: 'Time Reporting',
  status_reports: 'Weekly Status Reports',
  project_dashboard: 'Project Dashboard',
  app_store: 'Hub App Store',
  files: 'Hub Files',
  ledger: 'Decisions',
  raid: 'RAID',
  expenses: 'Expenses',
  resources: 'Resources',
  readiness: 'Readiness',
  settings: 'Settings',
};

export default function BreadcrumbBar() {
  const { state, dispatch } = useHub();
  const [trail, setTrail] = useState<BreadcrumbTrail | null>(null);
  useEffect(() => {
    const update = (event: Event) => setTrail((event as CustomEvent<BreadcrumbTrail | null>).detail || null);
    window.addEventListener('hub:breadcrumb', update);
    return () => window.removeEventListener('hub:breadcrumb', update);
  }, []);
  const current: BreadcrumbItem = { label: VIEW_LABELS[state.view], view: state.view };
  const items = trail?.items || (state.view === 'home' ? [current] : [{ label: VIEW_LABELS.home, view: 'home' as ViewType }, current]);
  const navigate = (item: BreadcrumbItem) => {
    if (item.view) dispatch({ type: 'setView', view: item.view });
    item.onClick?.();
  };
  return (
    <nav aria-label="Breadcrumb" className="mb-3 flex min-w-0 items-center gap-1.5 rounded-2xl border border-line bg-[var(--surface-soft)] px-2 py-1.5 text-[11px] shadow-sm backdrop-blur-md">
      {trail?.onBack && <button type="button" onClick={trail.onBack} className="btn-glass flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold"><ArrowLeft size={12} aria-hidden="true" /><span className="max-w-28 truncate">{trail.backLabel || 'Back'}</span></button>}
      <ol className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {items.map((item, index) => {
          const last = index === items.length - 1;
          const clickable = Boolean(item.view || item.onClick) && !last;
          return <li key={`${item.label}:${index}`} className="flex min-w-0 shrink-0 items-center gap-1">
            {index > 0 && <ChevronRight size={11} className="shrink-0 text-slate-400" aria-hidden="true" />}
            {clickable ? <button type="button" onClick={() => navigate(item)} className="max-w-44 truncate rounded px-1 py-0.5 font-semibold text-blue-700 hover:bg-blue-500/10 hover:underline">{item.label}</button> : <span aria-current={last ? 'page' : undefined} className={cn('max-w-52 truncate px-1 py-0.5', last ? 'font-bold text-navy' : 'font-semibold text-slate-500')} title={item.label}>{item.label}</span>}
          </li>;
        })}
      </ol>
    </nav>
  );
}
