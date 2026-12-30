import React, { useEffect, useRef, useState } from 'react';
import { LayoutGrid, CalendarDays, ChartColumn, ChevronLeft, ChevronRight, Clock3, FileBarChart2, Flag, FolderOpen, Gauge, Hexagon, Layers, ListChecks, MoreHorizontal, PiggyBank, Settings, TriangleAlert, Users, Workflow } from 'lucide-react';
import { createPortal } from 'react-dom';
import { useHub } from '../store/HubContext';
import type { ViewType } from '../types';
import { cn } from '../utils';
import { api } from '../lib/api';
import AccountMenu from './AccountMenu';

const ICONS: Record<string, React.ElementType> = {
  home: Hexagon,
  roadmap: CalendarDays,
  program: ChartColumn,
  projects: Layers,
  work: ListChecks,
  gates: Flag,
  ledger: Workflow,
  raid: TriangleAlert,
  time: Clock3,
  expenses: PiggyBank,
  files: FolderOpen,
  resources: Users,
  readiness: Gauge,
  status: FileBarChart2,
  app_store: LayoutGrid,
  settings: Settings,
};

type MenuItem = { id: string; label: string; icon_key?: string; visible?: boolean; pinned?: boolean; position?: number };
type NavMetrics = { availableHeight: number; buttonHeight: number; gap: number };

function LogoMedallion() {
  return (
    <span className="relative flex aspect-square h-10 w-10 shrink-0 items-center justify-center rounded-full p-[3px]" style={{ background: 'linear-gradient(135deg,#FCE0D6 0%,#DF9386 38%,#B8656E 72%,#F2C1B6 100%)' }}>
      <span className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-[#08162E]">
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
  const [metrics, setMetrics] = useState<NavMetrics>({ availableHeight: 0, buttonHeight: 40, gap: 6 });
  const navRef = useRef<HTMLElement>(null);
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
    const nav = navRef.current;
    if (!nav) return;
    const measure = () => {
      const sample = nav.querySelector<HTMLElement>('[data-sidebar-slot]');
      const buttonHeight = sample?.getBoundingClientRect().height || 40;
      const gap = Number.parseFloat(getComputedStyle(nav).rowGap) || 6;
      const availableHeight = nav.clientHeight;
      setMetrics(current => current.availableHeight === availableHeight && current.buttonHeight === buttonHeight && current.gap === gap ? current : { availableHeight, buttonHeight, gap });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(nav);
    const sample = nav.querySelector<HTMLElement>('[data-sidebar-slot]');
    if (sample) observer.observe(sample);
    return () => observer.disconnect();
  });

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

  const visible = Array.from(new Map(menu.filter(item => item.visible !== false && item.id !== 'settings').map(item => [item.id, item])).values()).sort((a, b) => Number(!a.pinned) - Number(!b.pinned) || (a.position ?? 0) - (b.position ?? 0));
  const pinnedItems = visible.filter(item => item.pinned);
  const unpinnedItems = visible.filter(item => !item.pinned);
  const maxVisibleSlots = metrics.availableHeight > 0 ? Math.max(1, Math.floor((metrics.availableHeight + metrics.gap) / (metrics.buttonHeight + metrics.gap))) : Number.MAX_SAFE_INTEGER;
  const moreRequired = unpinnedItems.length > 0 || pinnedItems.length > maxVisibleSlots;
  const visiblePinnedCount = Math.max(0, Math.min(pinnedItems.length, maxVisibleSlots - (moreRequired ? 1 : 0)));
  const pinned = pinnedItems.slice(0, visiblePinnedCount);
  const overflowItems = [...unpinnedItems, ...pinnedItems.slice(visiblePinnedCount)];
  const moreActive = overflowItems.some(item => item.id === state.view);
  const settingsActive = state.view === 'settings';

  const go = (view: ViewType) => {
    dispatch({ type: 'setView', view });
    setMoreOpen(false);
    if (window.innerWidth < 768 && !collapsed) dispatch({ type: 'toggleSidebar' });
  };
  const openMore = () => {
    const rect = moreRef.current?.getBoundingClientRect();
    if (rect) {
      const width = overflowItems.length > 6 ? Math.min(420, window.innerWidth - 16) : 208;
      const rows = overflowItems.length > 6 ? Math.ceil(overflowItems.length / 2) : overflowItems.length;
      const height = Math.max(48, rows * 38 + 12);
      setMorePos({
        top: Math.max(8, Math.min(rect.top, window.innerHeight - height - 8)),
        left: Math.max(8, Math.min(rect.right + 8, window.innerWidth - width - 8)),
      });
    }
    setMoreOpen(current => !current);
  };
  const renderNavButton = (item: MenuItem) => {
    const active = state.view === item.id;
    const Icon = ICONS[item.icon_key || item.id] || Hexagon;
    return (
      <button type="button" key={item.id} data-sidebar-slot="true" title={item.label} aria-label={item.label} aria-current={active ? 'page' : undefined} onClick={() => go(item.id as ViewType)} className={cn('sidebar-nav-button group relative flex shrink-0 items-center rounded-2xl text-[13px] font-semibold transition', collapsed ? 'mx-auto h-10 w-10 justify-center' : 'h-10 w-full min-w-0 gap-1 px-1', active ? 'btn-glass-primary sidebar-active text-white' : 'text-slate-700 hover:bg-[var(--surface-soft)] hover:text-slate-950')}>
        <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl', collapsed && 'mx-auto')}>
          <Icon size={19} strokeWidth={1.8} className="shrink-0" aria-hidden="true" />
        </span>
        {!collapsed && <span className="min-w-0 flex-1 truncate whitespace-nowrap text-left">{item.label}</span>}
      </button>
    );
  };

  return (
    <>
      {!collapsed && <button type="button" aria-label="Close navigation" className="fixed inset-0 z-40 bg-slate-950/30 backdrop-blur-sm md:hidden" onClick={() => dispatch({ type: 'toggleSidebar' })} />}
      <aside className={cn('sidebar-dock glass-elevated sticky top-2.5 z-30 m-2.5 flex h-[calc(100dvh-1.25rem)] shrink-0 flex-col overflow-visible rounded-[24px] transition-[width] duration-200', collapsed ? 'w-[72px]' : 'w-[256px]', !collapsed && 'max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:z-50 max-md:m-0 max-md:h-dvh max-md:rounded-l-none')}>
        <button type="button" onClick={() => dispatch({ type: 'toggleSidebar' })} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} className="glass-elevated absolute -right-3.5 top-7 z-30 flex h-7 w-7 items-center justify-center rounded-full border text-slate-600 shadow-md hover:text-blue-700">
          {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
        </button>
        <div className={cn('mb-2 mt-3 flex h-10 shrink-0 items-center', collapsed ? 'justify-center px-2' : 'px-4')}>
          <button type="button" onClick={() => go('home')} aria-label="Go to Program Overview" title="Program Overview" className="sidebar-logo flex aspect-square h-10 w-10 shrink-0 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"><LogoMedallion /></button>
        </div>
        <nav ref={navRef} aria-label="Main navigation" className={cn('sidebar-nav flex min-h-0 flex-1 flex-col gap-1.5 overflow-visible', collapsed ? 'px-2.5' : 'px-3')}>
          {pinned.map(item => renderNavButton(item))}
          {overflowItems.length > 0 && (
            <button type="button" ref={moreRef} data-sidebar-slot="true" title="More" aria-label="More navigation items" aria-haspopup="menu" aria-expanded={moreOpen} onClick={openMore} className={cn('sidebar-nav-button group relative flex shrink-0 items-center rounded-2xl text-[13px] font-semibold transition', collapsed ? 'mx-auto h-10 w-10 justify-center' : 'h-10 w-full min-w-0 gap-1 px-1', moreActive ? 'sidebar-more-active' : 'text-slate-700 hover:bg-[var(--surface-soft)] hover:text-slate-950')}>
              <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl', collapsed && 'mx-auto')}><MoreHorizontal size={19} strokeWidth={1.8} className="shrink-0" aria-hidden="true" /></span>
              {!collapsed && <span className="min-w-0 flex-1 truncate whitespace-nowrap text-left">More (⋯)</span>}
              {moreActive && <span aria-hidden="true" className={cn('absolute h-1.5 w-1.5 rounded-full bg-blue-500', collapsed ? 'right-0.5 top-0.5' : 'right-2 top-2')} />}
            </button>
          )}
        </nav>
        {moreOpen && morePos && createPortal(
          <div ref={flyoutRef} role="menu" aria-label="More navigation items" className={cn('menu-surface fixed z-[110] rounded-2xl border p-1.5 shadow-2xl', overflowItems.length > 6 ? 'grid w-[min(420px,calc(100vw-1rem))] grid-cols-2' : 'min-w-[208px]')} style={{ top: morePos.top, left: morePos.left }}>
            {overflowItems.map(item => {
              const Icon = ICONS[item.icon_key || item.id] || Hexagon;
              return <button type="button" role="menuitem" key={item.id} onClick={() => go(item.id as ViewType)} className={cn('flex w-full min-w-0 items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold hover:bg-blue-500/10 hover:text-blue-700', state.view === item.id && 'bg-blue-500/10 text-blue-700')}><Icon size={16} strokeWidth={1.8} className="shrink-0" aria-hidden="true" /><span className="truncate whitespace-nowrap">{item.label}</span></button>;
            })}
          </div>,
          document.body,
        )}
        <div className={cn('sidebar-footer mt-auto flex shrink-0 flex-col items-center gap-2 border-t pb-3 pt-2', collapsed ? 'px-2' : 'px-3')}>
          <button type="button" title="Settings" aria-label="Settings" aria-current={settingsActive ? 'page' : undefined} onClick={() => go('settings')} className={cn('sidebar-nav-button group relative flex shrink-0 items-center rounded-2xl text-[13px] font-semibold transition', collapsed ? 'mx-auto h-10 w-10 justify-center' : 'h-10 w-full min-w-0 gap-1 px-1', settingsActive ? 'btn-glass-primary sidebar-active text-white' : 'text-slate-700 hover:bg-[var(--surface-soft)] hover:text-slate-950')}>
            <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl', collapsed && 'mx-auto')}><Settings size={19} strokeWidth={1.8} className="shrink-0" aria-hidden="true" /></span>
            {!collapsed && <span className="min-w-0 flex-1 truncate whitespace-nowrap text-left">Settings</span>}
          </button>
          <AccountMenu collapsed={collapsed} onNavigate={go} />
        </div>
      </aside>
    </>
  );
}
