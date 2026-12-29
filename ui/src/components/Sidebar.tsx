import React, { useEffect, useRef, useState } from 'react';
import { LayoutGrid, CalendarDays, ChartColumn, ChevronLeft, ChevronRight, Clock3, FileBarChart2, Flag, Gauge, Hexagon, Layers, ListChecks, MoreHorizontal, PiggyBank, Settings, ShieldAlert, TriangleAlert, Users, Workflow } from 'lucide-react';
import { createPortal } from 'react-dom';
import { useHub } from '../store/HubContext';
import type { ViewType } from '../types';
import { cn } from '../utils';
import { api } from '../lib/api';

function LogoMedallion() {
  return (
    <span className="relative flex h-10 w-10 min-h-[40px] min-w-[40px] shrink-0 aspect-square items-center justify-center rounded-full p-[3px]"
      style={{ background: 'linear-gradient(135deg,#FCE0D6 0%,#DF9386 38%,#B8656E 72%,#F2C1B6 100%)', boxShadow: '0 8px 20px -4px rgba(150,72,84,0.48), 0 2px 6px rgba(15,28,56,0.22), inset 0 1px 1px rgba(255,255,255,0.90)' }}>
      <span className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-full"
        style={{ background: 'radial-gradient(circle at 30% 25%, #1E3A6E 0%, #0D1E3D 58%, #071126 100%)', boxShadow: 'inset 0 1.5px 2px rgba(255,232,224,0.35), inset 0 -2px 4px rgba(0,0,0,0.65)' }}>
        <svg viewBox="0 0 24 24" className="h-5 w-5" style={{ filter: 'drop-shadow(0 1px 2px rgba(0,0,0,0.45))' }}>
          <defs><linearGradient id="roseH" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#FFF0EB" /><stop offset="0.5" stopColor="#F4C2B6" /><stop offset="1" stopColor="#D9887C" /></linearGradient></defs>
          <path d="M6 4v16M18 4v16M6 12h12" stroke="url(#roseH)" strokeWidth="3.2" strokeLinecap="round" fill="none" />
        </svg>
      </span>
    </span>
  );
}

export default function Sidebar() {
  const { state, dispatch } = useHub();
  const perms = state.me?.permissions || {};
  const collapsed = state.sidebarCollapsed;
  const [me, setMe] = useState<any>(null);
  const [menu, setMenu] = useState<any[]>([]);
  const [moreOpen, setMoreOpen] = useState(false);
  const [morePos, setMorePos] = useState<{ top: number; left: number } | null>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { const l = () => api<any>('/menu-config').then(d => setMenu(d.items || [])).catch(() => {}); l(); window.addEventListener('hub:menu-changed', l); window.addEventListener('hub:modules-changed', l); return () => { window.removeEventListener('hub:menu-changed', l); window.removeEventListener('hub:modules-changed', l); }; }, []);
  useEffect(() => { api<any>('/me').then(setMe).catch(() => {}); }, []);
  useEffect(() => { if (window.innerWidth < 1024 && !state.sidebarCollapsed) dispatch({ type: 'toggleSidebar' }); }, []);
  const ICONS: Record<string, React.ElementType> = { home: Hexagon, program: CalendarDays, projects: Layers, work: ListChecks, gates: Flag, ledger: Workflow, raid: TriangleAlert, time: Clock3, expenses: PiggyBank, resources: Users, readiness: Gauge, list: ChartColumn, risks: ShieldAlert, status_reports: FileBarChart2, roadmap: CalendarDays, app_store: LayoutGrid, settings: Settings };
  const vis = menu.filter(m => (m.id !== 'time' || perms.can_time_report || perms.can_approve_time) && (m.id !== 'expenses' || perms.can_expenses));
  const pinned = vis.filter(m => m.pinned).slice(0, 7);
  const overflow = [...vis.filter(m => !m.pinned), ...vis.filter(m => m.pinned).slice(7), ...(vis.every(m => m.id !== 'roadmap') ? [{ id: 'roadmap', label: 'Roadmap', pinned: false }] : []), ...(vis.every(m => m.id !== 'app_store') ? [{ id: 'app_store', label: 'App Store', pinned: false }] : [])];
  const go = (v: ViewType) => { dispatch({ type: 'setView', view: v }); if (window.innerWidth < 768) dispatch({ type: 'toggleSidebar' }); };
  const initials = ((me?.name || me?.username || '?').split(/\s+/).map((w: string) => w[0]).join('').slice(0, 2) || '?').toUpperCase();

  const asideCls = cn(
    'glass-elevated m-3 flex h-[calc(100dvh-1.5rem)] sticky top-3 flex-col overflow-visible rounded-[26px] transition-[width] duration-200 ease-out',
    collapsed ? 'w-[72px]' : 'w-[256px]',
    !collapsed && 'max-md:fixed max-md:left-0 max-md:top-0 max-md:z-50 max-md:h-full max-md:rounded-l-none'
  );

  return (
    <>
      {!collapsed && <div className="fixed inset-0 z-40 bg-slate-900/20 backdrop-blur-sm md:hidden" onClick={() => dispatch({ type: 'toggleSidebar' })} />}
      <aside className={asideCls}>
        {/* floating right-edge toggle */}
        <button onClick={() => dispatch({ type: 'toggleSidebar' })} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="glass-elevated absolute -right-3.5 top-6 z-30 flex h-7 w-7 items-center justify-center rounded-full border border-white/90 text-slate-600 shadow-[0_4px_12px_rgba(15,35,75,0.16)] transition-all hover:scale-105 hover:text-[#2563EB] active:scale-95">
          {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
        </button>

        {/* header */}
        <div className={cn('flex items-center gap-3 px-4 pb-3 pt-4', collapsed && 'justify-center px-2')}>
          <button onClick={() => go('home')} title="The Hub — Program Overview" className="shrink-0"><LogoMedallion /></button>
          {!collapsed && (
            <div className="min-w-0">
              <div className="whitespace-nowrap text-[15px] font-bold tracking-tight text-[#0F1E3A]">The Hub</div>
              <div className="whitespace-nowrap text-[11px] font-medium text-[#B36A6E]">The Milestone Hub</div>
            </div>
          )}
        </div>

        {!collapsed && (
          <div className="px-3 pb-2">
            <input placeholder="Quick search..." className="input-glass w-full px-3.5 py-2 text-[12px] text-slate-700 placeholder:text-slate-500"
              onKeyDown={(e) => { if (e.key === 'Enter') window.dispatchEvent(new Event('hub:focus-search')); }} />
          </div>
        )}
        {!collapsed && <div className="px-4 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Workspace</div>}

        <nav className={cn('flex-1 min-h-0 space-y-1', collapsed ? 'px-2.5' : 'px-3')}>
          {pinned.map(n => {
            const active = state.view === n.id;
            const Icon = ICONS[n.id] || Hexagon;
            return (
              <button key={n.id} title={n.label} onClick={() => go(n.id as ViewType)}
                className={cn('flex items-center gap-2.5 rounded-2xl text-[13px] font-semibold transition',
                  collapsed ? 'mx-auto h-11 w-11 justify-center' : 'w-full px-3 py-2',
                  active ? 'btn-glass-primary text-white' : 'text-slate-700 hover:bg-white/60 hover:text-slate-950')}>
                <Icon size={18} className="shrink-0" />
                {!collapsed && <span className="truncate">{n.label}</span>}
              </button>
            );
          })}
          {overflow.length > 0 && (
            <button ref={moreRef} title="More" onClick={() => { const r = moreRef.current?.getBoundingClientRect(); if (r) setMorePos({ top: r.top, left: r.right + 8 }); setMoreOpen(!moreOpen); }}
              className={cn('flex items-center gap-2.5 rounded-2xl text-[13px] font-semibold text-slate-700 hover:bg-white/60 hover:text-slate-950', collapsed ? 'mx-auto h-10 w-10 justify-center' : 'w-full px-3 py-2', overflow.some(o => o.id === state.view) && 'bg-blue-500/10 text-[#2563EB]')}>
              <MoreHorizontal size={18} className="shrink-0" />
              {!collapsed && <span>More</span>}
            </button>
          )}
        </nav>
        {moreOpen && morePos && createPortal(
          <div className="fixed z-[110] min-w-[200px] rounded-2xl border border-white/95 p-1.5 shadow-2xl" style={{ top: morePos.top, left: morePos.left, background: 'rgba(255,255,255,0.94)', backdropFilter: 'blur(28px) saturate(180%)' }}>
            {overflow.map(n => {
              const Icon = ICONS[n.id] || Hexagon;
              return <button key={n.id} onClick={() => { setMoreOpen(false); go(n.id as ViewType); }} className={cn('flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold hover:bg-blue-500/10 hover:text-[#2563EB]', state.view === n.id && 'bg-blue-500/10 text-[#2563EB]')}><Icon size={15} />{n.label}</button>;
            })}
          </div>, document.body)}
        {moreOpen && <div className="fixed inset-0 z-[105]" onClick={() => setMoreOpen(false)} />}

        <div className={cn('shrink-0 border-t border-slate-900/10 pt-2 pb-3 flex flex-col gap-2', collapsed ? 'items-center' : 'px-3')}>
          <button title="Settings" onClick={() => go('settings')}
            className={cn('flex items-center gap-2.5 rounded-2xl text-[13px] font-semibold text-slate-700 hover:bg-white/60 hover:text-slate-950', collapsed ? 'h-11 w-11 justify-center' : 'w-full px-3 py-2', state.view === 'settings' && 'btn-glass-primary text-white')}>
            <Settings size={18} className="shrink-0" />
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
