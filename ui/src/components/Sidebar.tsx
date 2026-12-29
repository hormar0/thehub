import React, { useEffect, useRef, useState } from 'react';
import { LayoutGrid, CalendarDays, ChartColumn, ChevronLeft, ChevronRight, Clock3, FileBarChart2, Flag, Gauge, Hexagon, Layers, ListChecks, MoreHorizontal, PiggyBank, Settings, ShieldAlert, TriangleAlert, Users, Workflow } from 'lucide-react';
import { createPortal } from 'react-dom';
import { useHub } from '../store/HubContext';
import type { ViewType } from '../types';
import { cn } from '../utils';
import { api } from '../lib/api';

const ICONS: Record<string, React.ElementType> = {
  home: Hexagon,
  program: CalendarDays,
  projects: Layers,
  work: ListChecks,
  gates: Flag,
  ledger: Workflow,
  raid: TriangleAlert,
  time: Clock3,
  expenses: PiggyBank,
  resources: Users,
  readiness: Gauge,
  list: ChartColumn,
  risks: ShieldAlert,
  status_reports: FileBarChart2,
  roadmap: CalendarDays,
  app_store: LayoutGrid,
  settings: Settings,
};

type MenuItem = { id: string; label: string; visible?: boolean; pinned?: boolean };

function LogoMedallion() {
  return (
    <span className="relative flex aspect-square h-10 w-10 shrink-0 items-center justify-center rounded-full p-[3px]" style={{ background: 'linear-gradient(135deg,#FCE0D6 0%,#DF9386 38%,#B8656E 72%,#F2C1B6 100%)' }}>
      <span className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-navy">
        <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true">
          <path d="M6 4v16M18 4v16M6 12h12" stroke="#F4C2B6" strokeWidth="3.2" strokeLinecap="round" fill="none" />
        </svg>
      </span>
    </span>
  );
}

export default function Sidebar() {
  const { state, dispatch } = useHub();
  const collapsed = state.sidebarCollapsed;
  const [menu, setMenu] = useState<MenuItem[]>([]);
  const [moreOpen, setMoreOpen] = useState(false);
  const [morePos, setMorePos] = useState<{ top: number; left: number } | null>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const flyoutRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    const load = () => api<any>('/menu-config').then(data => {
      if (active) setMenu(data.sidebar_items || data.items || []);
    }).catch(() => { if (active) setMenu([]); });
    load();
    window.addEventListener('hub:menu-changed', load);
    window.addEventListener('hub:modules-changed', load);
    return () => {
      active = false;
      window.removeEventListener('hub:menu-changed', load);
      window.removeEventListener('hub:modules-changed', load);
    };
  }, []);

  useEffect(() => {
    if (!moreOpen) return;
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMoreOpen(false);
        moreRef.current?.focus();
      }
    };
    const pointer = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (!flyoutRef.current?.contains(target) && !moreRef.current?.contains(target)) setMoreOpen(false);
    };
    const close = () => setMoreOpen(false);
    document.addEventListener('keydown', key);
    document.addEventListener('mousedown', pointer);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    return () => {
      document.removeEventListener('keydown', key);
      document.removeEventListener('mousedown', pointer);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [moreOpen]);

  const permissions = state.me?.permissions || {};
  const visible = menu.filter(item => item.visible !== false && (item.id !== 'time' || permissions.can_time_report || permissions.can_approve_time) && (item.id !== 'expenses' || permissions.can_expenses));
  const pinned = visible.filter(item => item.pinned).slice(0, 6);
  const overflow = [
    ...visible.filter(item => !item.pinned),
    ...visible.filter(item => item.pinned).slice(6),
  ];
  const go = (view: ViewType) => {
    dispatch({ type: 'setView', view });
    setMoreOpen(false);
    if (window.innerWidth < 768 && !collapsed) dispatch({ type: 'toggleSidebar' });
  };
  const openMore = () => {
    const rect = moreRef.current?.getBoundingClientRect();
    if (rect) {
      const width = overflow.length > 6 ? Math.min(420, window.innerWidth - 16) : 208;
      const rows = overflow.length > 6 ? Math.ceil(overflow.length / 2) : overflow.length;
      const height = Math.max(48, rows * 38 + 12);
      setMorePos({
        top: Math.max(8, Math.min(rect.top, window.innerHeight - height - 8)),
        left: Math.max(8, Math.min(rect.right + 8, window.innerWidth - width - 8)),
      });
    }
    setMoreOpen(current => !current);
  };
  const me = state.me;
  const initials = (me?.name || me?.username || '?').split(/\s+/).map(word => word[0]).join('').slice(0, 2).toUpperCase();

  return (
    <>
      {!collapsed && <button type="button" aria-label="Close navigation" className="fixed inset-0 z-40 bg-slate-950/30 backdrop-blur-sm md:hidden" onClick={() => dispatch({ type: 'toggleSidebar' })} />}
      <aside className={cn('glass-elevated sticky top-3 m-3 flex h-[calc(100dvh-1.5rem)] shrink-0 flex-col overflow-visible rounded-[26px] transition-[width] duration-200', collapsed ? 'w-[72px]' : 'w-[256px]', !collapsed && 'max-md:fixed max-md:left-0 max-md:top-0 max-md:z-50 max-md:h-full max-md:rounded-l-none')}>
        <button type="button" onClick={() => dispatch({ type: 'toggleSidebar' })} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} className="glass-elevated absolute -right-3.5 top-6 z-30 flex h-7 w-7 items-center justify-center rounded-full border text-slate-600 shadow-md hover:text-blue-700">
          {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
        </button>
        <div className={cn('flex shrink-0 items-center gap-3 px-4 pb-3 pt-4', collapsed && 'justify-center px-2')}>
          <button type="button" onClick={() => go('home')} aria-label="The Hub — Program Overview" className="shrink-0 rounded-full"><LogoMedallion /></button>
          {!collapsed && <div className="min-w-0"><div className="whitespace-nowrap text-[15px] font-bold tracking-tight text-navy">The Hub</div><div className="whitespace-nowrap text-[11px] font-medium text-slate-500">The Milestone Hub</div></div>}
        </div>
        {!collapsed && <div className="shrink-0 px-4 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Workspace</div>}
        <nav aria-label="Main navigation" className={cn('shrink-0 space-y-1', collapsed ? 'px-2.5' : 'px-3')}>
          {pinned.map(item => {
            const active = state.view === item.id;
            const Icon = ICONS[item.id] || Hexagon;
            return (
              <button type="button" key={item.id} title={item.label} aria-label={item.label} aria-current={active ? 'page' : undefined} onClick={() => go(item.id as ViewType)} className={cn('flex items-center gap-2.5 rounded-2xl text-[13px] font-semibold transition', collapsed ? 'mx-auto h-11 w-11 justify-center' : 'w-full px-3 py-2', active ? 'btn-glass-primary text-white' : 'text-slate-700 hover:bg-white/60 hover:text-slate-950')}>
                <Icon size={18} className="shrink-0" aria-hidden="true" />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
          {overflow.length > 0 && (
            <button type="button" ref={moreRef} title="More" aria-label="More navigation items" aria-haspopup="menu" aria-expanded={moreOpen} onClick={openMore} className={cn('flex items-center gap-2.5 rounded-2xl text-[13px] font-semibold text-slate-700 hover:bg-white/60 hover:text-slate-950', collapsed ? 'mx-auto h-10 w-10 justify-center' : 'w-full px-3 py-2', overflow.some(item => item.id === state.view) && 'bg-blue-500/10 text-blue-700')}>
              <MoreHorizontal size={18} className="shrink-0" aria-hidden="true" />
              {!collapsed && <span>More (⋯)</span>}
            </button>
          )}
        </nav>
        {moreOpen && morePos && createPortal(
          <div ref={flyoutRef} role="menu" aria-label="More navigation items" className={cn('menu-surface fixed z-[110] rounded-2xl border p-1.5 shadow-2xl', overflow.length > 6 ? 'grid w-[min(420px,calc(100vw-1rem))] grid-cols-2' : 'min-w-[208px]')} style={{ top: morePos.top, left: morePos.left }}>
            {overflow.map(item => {
              const Icon = ICONS[item.id] || Hexagon;
              return <button type="button" role="menuitem" key={item.id} onClick={() => go(item.id as ViewType)} className={cn('flex w-full min-w-0 items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold hover:bg-blue-500/10 hover:text-blue-700', state.view === item.id && 'bg-blue-500/10 text-blue-700')}><Icon size={15} className="shrink-0" aria-hidden="true" /><span className="truncate">{item.label}</span></button>;
            })}
          </div>,
          document.body,
        )}
        <div className={cn('mt-auto flex shrink-0 flex-col gap-2 border-t border-slate-900/10 pb-3 pt-2', collapsed ? 'items-center' : 'px-3')}>
          <button type="button" title="Settings" aria-label="Settings" onClick={() => go('settings')} className={cn('flex items-center gap-2.5 rounded-2xl text-[13px] font-semibold text-slate-700 hover:bg-white/60 hover:text-slate-950', collapsed ? 'h-11 w-11 justify-center' : 'w-full px-3 py-2', state.view === 'settings' && 'btn-glass-primary text-white')}>
            <Settings size={18} className="shrink-0" aria-hidden="true" />
            {!collapsed && 'Settings'}
          </button>
          <div className={cn('flex items-center gap-2', collapsed ? 'justify-center' : '')} title={me ? `${me.name} (${me.role})` : ''}>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-navy text-[11px] font-bold text-white">{initials}</span>
            {!collapsed && me && <div className="min-w-0"><div className="truncate text-[12px] font-bold text-slate-800">{me.name}</div><div className="text-[10px] text-slate-500">{me.role}</div></div>}
          </div>
        </div>
      </aside>
    </>
  );
}
