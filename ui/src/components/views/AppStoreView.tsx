import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { Check, Info, Play, Search, Star } from 'lucide-react';
import { api } from '../../lib/api';
import { getAppIcon } from '../../lib/appIcons';
import { downloadTextToHub } from '../../lib/fileExport';
import { cn } from '../../utils';
import { useHub } from '../../store/HubContext';
import type { ViewType } from '../../types';
import { EmptyState, ErrorState, LoadingState, inputCls } from '../ui';
import { ConfirmDialog, Modal, useToast } from '../Dialog';
import RowActionMenu, { ActionMenu, type RowAction } from '../RowActionMenu';
import { publishBreadcrumb } from '../BreadcrumbBar';

type Screenshot = { title: string; image_url: string; caption: string };
type StoreItem = {
  kind: 'module' | 'agent';
  id: string;
  name: string;
  label: string;
  description: string;
  long_description: string;
  tagline?: string;
  icon_key: string;
  accent_from: string;
  accent_to: string;
  cover_image_url: string;
  cover_credit_name: string;
  cover_credit_url: string;
  screenshots: Screenshot[];
  publisher: string;
  price_cents: number;
  billing_cycle: 'included' | 'one_time' | 'monthly';
  owned: number;
  enabled: number;
  rating: number;
  rating_count: number;
  usage_label: string;
  app_size_label: string;
  whats_new: string;
  highlights: string[];
  openable: boolean;
  route_view: string;
  version: string;
  availability?: string;
  featured?: number;
  fabric_group?: string;
  phase?: string;
  release_tag?: string;
  is_anchor?: number;
  who_for?: string;
  what_you_ask?: string;
  what_you_get?: string;
  boundary_not_do?: string;
  preconditions?: string;
  what_changes?: string;
  grounding?: string;
};
type StoreData = {
  modules: StoreItem[];
  agents: StoreItem[];
  counts: { modules_total: number; agents_total: number; total_installed: number };
  is_admin: boolean;
  mistral_configured: boolean;
};
type SelectedApp = { kind: 'module' | 'agent'; id: string };
type RunResult = { engine: string; reply: string };

const errorText = (reason: unknown) => reason instanceof Error ? reason.message : String(reason);
const sameItem = (left: StoreItem | null, right: StoreItem) => Boolean(left && left.kind === right.kind && left.id === right.id);
const formatPrice = (cents: number) => `$${(cents / 100).toFixed(cents % 100 === 0 ? 0 : 2)}`;
const cycleLabel = (cycle: StoreItem['billing_cycle']) => cycle === 'monthly' ? '/mo' : cycle === 'one_time' ? ' once' : '';

function AppIconBadge({ item, size = 48, className }: { item: StoreItem; size?: number; className?: string }) {
  const Icon = getAppIcon(item.icon_key);
  return <span className={cn('app-icon-badge flex shrink-0 items-center justify-center rounded-[14px] text-white shadow-lg shadow-slate-950/15', className)} style={{ width: size, height: size }}><Icon size={size * 0.52} strokeWidth={1.8} aria-hidden="true" /></span>;
}

function Photo({ item, url, className, imageClassName }: { item: StoreItem; url: string; className?: string; imageClassName?: string }) {
  const [failed, setFailed] = useState(false);
  const Icon = getAppIcon(item.icon_key);
  useEffect(() => setFailed(false), [url]);
  return (
    <div className={cn('app-photo-fallback relative overflow-hidden', className)}>
      {!failed && <><img src={url} alt="" className={cn('h-full w-full object-cover', imageClassName)} onError={() => setFailed(true)} /><div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-slate-900/25 via-slate-800/10 to-[#0f1e3a]/45" /></>}
      {failed && <Icon className="absolute left-1/2 top-1/2 h-24 w-24 -translate-x-1/2 -translate-y-1/2 text-white/20" strokeWidth={1} aria-hidden="true" />}
    </div>
  );
}

export default function AppStoreView() {
  const toast = useToast();
  const { dispatch } = useHub();
  const [data, setData] = useState<StoreData | null>(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<SelectedApp | null>(null);
  const [detail, setDetail] = useState<StoreItem | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [runPrompt, setRunPrompt] = useState('');
  const [runOut, setRunOut] = useState<RunResult | null>(null);
  const [running, setRunning] = useState(false);
  const [disableItem, setDisableItem] = useState<StoreItem | null>(null);
  const [purchaseItem, setPurchaseItem] = useState<StoreItem | null>(null);
  const [purchasing, setPurchasing] = useState(false);
  const [qaOpen, setQaOpen] = useState(false);
  const [qaData, setQaData] = useState<any>(null);
  const [qaLoading, setQaLoading] = useState(false);
  const [qaRunning, setQaRunning] = useState(false);
  const [qaError, setQaError] = useState('');
  const detailRequest = useRef(0);
  const selectedRef = useRef<SelectedApp | null>(null);
  const scrollPosition = useRef({ main: 0, window: 0 });
  selectedRef.current = selected;

  const load = useCallback(async () => {
    try {
      const payload = await api<StoreData>('/app-store');
      setData(payload);
      setError('');
    } catch (reason) {
      setError(errorText(reason));
    }
  }, []);

  useEffect(() => {
    load();
    const changed = () => load();
    window.addEventListener('hub:modules-changed', changed);
    return () => window.removeEventListener('hub:modules-changed', changed);
  }, [load]);

  const restoreScroll = useCallback(() => {
    window.requestAnimationFrame(() => {
      const main = document.querySelector<HTMLElement>('main');
      if (main) main.scrollTop = scrollPosition.current.main;
      window.scrollTo({ top: scrollPosition.current.window });
    });
  }, []);

  const closeDetail = useCallback(() => {
    detailRequest.current += 1;
    setSelected(null);
    setDetail(null);
    setDetailError('');
    setRunOut(null);
    restoreScroll();
  }, [restoreScroll]);

  useEffect(() => {
    const popstate = () => { if (selectedRef.current) closeDetail(); };
    window.addEventListener('popstate', popstate);
    return () => window.removeEventListener('popstate', popstate);
  }, [closeDetail]);

  const focusAgentConsole = useCallback(() => {
    window.setTimeout(() => {
      const consoleSection = document.getElementById('agent-run-console');
      consoleSection?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      document.getElementById('agent-run-prompt')?.focus({ preventScroll: true });
    }, 80);
  }, []);

  const openDetail = useCallback((item: StoreItem, focusRunner = false) => {
    const main = document.querySelector<HTMLElement>('main');
    scrollPosition.current = { main: main?.scrollTop || 0, window: window.scrollY };
    const next = { kind: item.kind, id: item.id };
    const request = ++detailRequest.current;
    setSelected(next);
    setDetail(null);
    setDetailError('');
    setDetailLoading(true);
    setRunPrompt(item.what_you_ask || '');
    setRunOut(null);
    if (!selectedRef.current) window.history.pushState({ ...(window.history.state || {}), hubAppDetail: `${item.kind}:${item.id}` }, '', window.location.href);
    if (main) main.scrollTop = 0;
    api<StoreItem>(`/app-store/detail?kind=${encodeURIComponent(item.kind)}&id=${encodeURIComponent(item.id)}`).then(payload => {
      if (request !== detailRequest.current) return;
      setDetail(payload);
      setDetailLoading(false);
      if (focusRunner) focusAgentConsole();
    }).catch(reason => {
      if (request !== detailRequest.current) return;
      setDetailError(errorText(reason));
      setDetailLoading(false);
    });
  }, [focusAgentConsole]);

  const backToStore = useCallback(() => {
    if (window.history.state?.hubAppDetail) window.history.back();
    else closeDetail();
  }, [closeDetail]);

  useEffect(() => {
    if (!selected) {
      publishBreadcrumb(null);
      return;
    }
    publishBreadcrumb({
      items: [{ label: 'Hub App Store', view: 'app_store', onClick: backToStore }, { label: detail?.label || 'Loading app…' }],
      backLabel: 'App Store',
      onBack: backToStore,
    });
  }, [selected, detail, backToStore]);

  const openApp = (item: StoreItem, event?: ReactMouseEvent) => {
    event?.stopPropagation();
    if (!item.owned || !item.enabled) return;
    if (item.kind === 'agent') {
      if (selectedRef.current?.kind === item.kind && selectedRef.current.id === item.id) focusAgentConsole();
      else openDetail(item, true);
      return;
    }
    if (item.openable && item.route_view) dispatch({ type: 'setView', view: item.route_view as ViewType });
  };

  const updateItem = useCallback((item: StoreItem) => {
    setData(current => current ? {
      ...current,
      modules: current.modules.map(candidate => candidate.kind === item.kind && candidate.id === item.id ? item : candidate),
      agents: current.agents.map(candidate => candidate.kind === item.kind && candidate.id === item.id ? item : candidate),
    } : current);
    setDetail(current => sameItem(current, item) ? item : current);
  }, []);

  const changeStatus = async (item: StoreItem, enabled: boolean) => {
    if (!data?.is_admin) {
      toast.push('error', 'Admin only');
      return false;
    }
    try {
      const result = await api<{ item: StoreItem }>('/app-store/status', 'POST', { kind: item.kind, id: item.id, enabled });
      updateItem(result.item);
      window.dispatchEvent(new Event('hub:modules-changed'));
      window.dispatchEvent(new Event('hub:menu-changed'));
      toast.push('success', `${item.label} ${enabled ? 'enabled' : 'disabled'}`);
      await load();
      return true;
    } catch (reason) {
      toast.push('error', errorText(reason));
      return false;
    }
  };

  const completePurchase = async (item: StoreItem) => {
    setPurchasing(true);
    try {
      const result = await api<{ requested: boolean; item?: StoreItem }>('/app-store/purchase', 'POST', { kind: item.kind, id: item.id });
      if (result.requested) toast.push('info', 'Purchase request sent to Admin');
      else {
        if (result.item) updateItem(result.item);
        window.dispatchEvent(new Event('hub:modules-changed'));
        window.dispatchEvent(new Event('hub:menu-changed'));
        toast.push('success', item.price_cents ? `${item.label} purchased` : `${item.label} added to your Hub`);
        await load();
      }
      setPurchaseItem(null);
    } catch (reason) {
      toast.push('error', errorText(reason));
    } finally {
      setPurchasing(false);
    }
  };

  const primaryAction = (item: StoreItem) => {
    if (!item.owned && item.price_cents > 0) return { label: `Buy · ${formatPrice(item.price_cents)}${cycleLabel(item.billing_cycle)}`, onClick: () => setPurchaseItem(item), className: 'bg-gradient-to-r from-amber-300 to-amber-500 text-slate-950 hover:from-amber-400 hover:to-amber-600' };
    if (!item.owned) return { label: 'Get', onClick: () => completePurchase(item), className: 'bg-blue-600 text-white hover:bg-blue-700' };
    if (!item.enabled) return data?.is_admin ? { label: 'Enable', onClick: () => changeStatus(item, true), className: 'bg-blue-600 text-white hover:bg-blue-700' } : { label: 'Disabled', onClick: () => undefined, className: 'glass-panel text-slate-500', disabled: true };
    if (item.openable) return { label: 'Open', onClick: (event?: ReactMouseEvent) => openApp(item, event), className: 'bg-blue-600 text-white shadow-sm hover:bg-blue-700' };
    return { label: 'Installed', onClick: () => undefined, className: 'bg-emerald-100 text-emerald-700', disabled: true };
  };

  const pinApp = async (item: StoreItem) => {
    if (!data?.is_admin || item.kind !== 'module' || !item.enabled || !item.openable) return;
    try {
      const menu = await api<any>('/menu-config');
      const items = (menu.all_items || menu.sidebar_items || []).map((entry: any) => ({ ...entry }));
      const target = items.find((entry: any) => entry.id === item.route_view || entry.requires_module === item.id || entry.requires_module === item.name);
      if (!target) throw new Error('No sidebar destination is available for this app');
      target.visible = true;
      target.pinned = true;
      await api('/menu-config', 'POST', { items });
      window.dispatchEvent(new Event('hub:menu-changed'));
      toast.push('success', `${item.label} pinned to Sidebar`);
    } catch (reason) {
      toast.push('error', errorText(reason));
    }
  };

  const resetPhoto = async (item: StoreItem) => {
    try {
      const result = await api<{ item: StoreItem }>('/app-store/reset-photo', 'POST', { kind: item.kind, id: item.id });
      updateItem(result.item);
      toast.push('success', 'Verified cover photo restored');
    } catch (reason) {
      toast.push('error', errorText(reason));
    }
  };

  const actionsFor = (item: StoreItem): RowAction[] => {
    return [
      { label: 'More information', icon: Info, onClick: () => openDetail(item) },
      ...(item.owned && item.enabled && item.openable ? [{ label: item.kind === 'agent' ? 'Run Agent' : 'Open', icon: Play, onClick: () => openApp(item) }] : []),
      ...(!item.owned ? [{ label: item.price_cents ? (data?.is_admin ? 'Buy' : 'Request Purchase') : 'Get', onClick: () => item.price_cents ? setPurchaseItem(item) : completePurchase(item) }] : []),
      ...(data?.is_admin && item.owned ? [{ label: item.enabled ? 'Disable' : 'Enable', destructive: Boolean(item.enabled), divider: true, onClick: () => item.enabled ? setDisableItem(item) : changeStatus(item, true) }] : []),
      ...(data?.is_admin && item.kind === 'module' && item.enabled && item.openable ? [{ label: 'Pin to Sidebar', onClick: () => pinApp(item) }] : []),
    ];
  };

  const runAgent = async (item: StoreItem) => {
    if (!item.enabled || !item.owned) {
      toast.push('info', 'Enable this agent before running it');
      return;
    }
    setRunning(true);
    setRunOut(null);
    try {
      const result = await api<RunResult>('/agents/run', 'POST', { name: item.name, prompt: runPrompt || item.what_you_ask || '' });
      setRunOut(result);
    } catch (reason) {
      toast.push('error', errorText(reason));
    } finally {
      setRunning(false);
    }
  };

  const exportAgents = async () => {
    try {
      const payload = await api<any>('/agents/export');
      await downloadTextToHub('implex-agents.json', JSON.stringify(payload, null, 2), 'application/json;charset=utf-8');
    } catch (reason) {
      toast.push('error', errorText(reason));
    }
  };

  const enableAllIncluded = async () => {
    if (!data) return;
    const candidates = [...data.modules, ...data.agents].filter(item => item.owned && !item.enabled);
    try {
      for (const item of candidates) await api('/app-store/status', 'POST', { kind: item.kind, id: item.id, enabled: true });
      await load();
      window.dispatchEvent(new Event('hub:modules-changed'));
      window.dispatchEvent(new Event('hub:menu-changed'));
      toast.push('success', `Enabled ${candidates.length} included app${candidates.length === 1 ? '' : 's'}`);
    } catch (reason) {
      toast.push('error', errorText(reason));
    }
  };

  const manageSidebar = () => {
    dispatch({ type: 'setView', view: 'settings' });
    window.setTimeout(() => window.dispatchEvent(new CustomEvent('hub:open-settings', { detail: 'role_menus' })), 0);
  };

  const openQa = async () => {
    setQaOpen(true);
    setQaLoading(true);
    setQaError('');
    try {
      setQaData(await api<any>('/qa/nightly/latest'));
    } catch (reason) {
      setQaError(errorText(reason));
    } finally {
      setQaLoading(false);
    }
  };

  const runNightly = async () => {
    setQaRunning(true);
    setQaError('');
    try {
      const result = await api<any>('/qa/nightly/run', 'POST', {});
      setQaData(result);
      toast.push(result.verdict === 'GO' ? 'success' : result.verdict === 'NO-GO' ? 'error' : 'info', `Nightly QA ${result.verdict}`);
    } catch (reason) {
      setQaError(errorText(reason));
      toast.push('error', errorText(reason));
    } finally {
      setQaRunning(false);
    }
  };

  if (!data) return error ? <ErrorState message={error} /> : <LoadingState label="Loading App Store…" />;
  const isAdmin = Boolean(data.is_admin);
  const modules = data.modules || [];
  const agents = data.agents || [];
  const agentTotal = data.counts?.agents_total ?? agents.length;
  const normalizedQuery = query.trim().toLowerCase();
  const matches = (item: StoreItem) => !normalizedQuery || `${item.label} ${item.name} ${item.description} ${item.publisher} ${item.fabric_group || ''}`.toLowerCase().includes(normalizedQuery);
  const filteredModules = modules.filter(matches);
  const filteredAgents = agents.filter(matches);
  const featured = modules.find(item => item.featured) || modules[0];
  const selectedDetail = selected && detail && selected.kind === detail.kind && selected.id === detail.id ? detail : null;

  const statusBadge = (item: StoreItem) => {
    if (!item.owned && item.price_cents > 0) return <span className="rounded-full bg-amber-300/95 px-2.5 py-1 text-[9px] font-extrabold text-slate-950 shadow-sm">{formatPrice(item.price_cents)}{cycleLabel(item.billing_cycle)}</span>;
    if (!item.owned) return <span className="rounded-full bg-amber-300/95 px-2.5 py-1 text-[9px] font-extrabold text-slate-950 shadow-sm">Free</span>;
    if (!item.enabled) return <span className="rounded-full glass-panel px-2.5 py-1 text-[9px] font-extrabold text-slate-600 shadow-sm">Disabled</span>;
    return <span className="flex items-center gap-1 rounded-full bg-emerald-400/95 px-2.5 py-1 text-[9px] font-extrabold text-emerald-950 shadow-sm"><Check size={10} />Installed</span>;
  };

  const renderPrimary = (item: StoreItem, fullWidth = false) => {
    const action = primaryAction(item);
    return <button type="button" disabled={action.disabled || purchasing} onClick={event => { event.stopPropagation(); action.onClick(event); }} className={cn('inline-flex items-center justify-center gap-1.5 rounded-full px-4 py-2 text-xs font-extrabold transition disabled:cursor-default disabled:opacity-60', action.className, fullWidth && 'w-full sm:flex-1')}>{action.label}</button>;
  };

  const renderTile = (item: StoreItem) => (
    <article key={`${item.kind}:${item.id}`} onClick={() => openDetail(item)} className="group glass-panel min-w-0 cursor-pointer overflow-hidden rounded-[20px] border border-white/60 shadow-sm transition duration-300 hover:-translate-y-0.5 hover:shadow-xl">
      <div className="relative h-32 sm:h-36">
        <Photo item={item} url={item.cover_image_url} className="absolute inset-0" imageClassName="transition duration-500 group-hover:scale-105" />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-slate-950/60 via-slate-950/5 to-slate-950/10" />
        <div className="absolute left-3 top-3">{statusBadge(item)}</div>
        <div className="absolute right-2 top-2 rounded-full bg-white/75 text-slate-700 shadow-sm backdrop-blur-md" onClick={event => event.stopPropagation()}><RowActionMenu label={`Actions for ${item.label}`} actions={actionsFor(item)} /></div>
      </div>
      <div className="relative px-4 pb-4">
        <AppIconBadge item={item} className="-mt-6 mb-3 ring-4 ring-white/70" />
        <button type="button" onClick={event => { event.stopPropagation(); openDetail(item); }} className="block max-w-full text-left text-sm font-extrabold leading-5 text-navy hover:text-blue-700">{item.label}</button>
        <p className="mt-1 line-clamp-2 min-h-8 text-[11px] leading-4 text-slate-500">{item.description}</p>
        <div className="mt-3 flex items-center gap-2" onClick={event => event.stopPropagation()}>
          <button type="button" onClick={() => openDetail(item)} className="rounded-full px-2 py-1 text-[10px] font-bold text-slate-500 hover:bg-slate-500/10 hover:text-blue-700">More info</button>
          <span className="flex-1" />
          {renderPrimary(item)}
        </div>
      </div>
    </article>
  );

  const renderStorefront = () => (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1"><h2 className="text-xl font-extrabold tracking-tight text-navy">Hub App Store</h2><p className="text-[11px] text-slate-500">All apps, modules & AI agents for The Hub</p></div>
        <div className="relative min-w-0 flex-1 sm:max-w-xs"><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input aria-label="Search App Store" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search apps..." className={inputCls + ' w-full py-2 pl-9 text-xs'} /></div>
        <ActionMenu label="App Store actions" actions={[
          { label: 'Refresh Store', onClick: () => load() },
          { label: 'Export Agents JSON', onClick: exportAgents },
          ...(isAdmin ? [{ label: 'Enable All Included', divider: true, onClick: enableAllIncluded }, { label: 'Manage Sidebar Menu', onClick: manageSidebar }, { label: 'Run Nightly QA', onClick: openQa }] : []),
        ]} />
      </div>
      {error && <ErrorState message={error} />}
      {featured && !normalizedQuery && <section className="relative mt-4 min-h-[260px] overflow-hidden rounded-[24px] bg-slate-950 shadow-xl">
        <Photo item={featured} url={featured.cover_image_url} className="absolute inset-0" />
        <div className="absolute inset-0 bg-gradient-to-r from-slate-950/90 via-slate-900/55 to-slate-900/20" />
        <div className="absolute right-3 top-3 rounded-full bg-white/15 text-white backdrop-blur-md [&>button]:text-white [&>button]:hover:bg-white/20 [&>button]:hover:text-white"><RowActionMenu label="Featured app actions" actions={actionsFor(featured)} /></div>
        <div className="relative z-10 flex min-h-[260px] max-w-2xl flex-col justify-end p-6 text-white sm:p-8">
          <span className="mb-3 w-fit rounded-full border border-white/25 bg-white/10 px-3 py-1 text-[9px] font-extrabold uppercase tracking-[0.2em] backdrop-blur-md">Featured</span>
          <h3 className="text-2xl font-extrabold tracking-tight sm:text-3xl">{featured.label}</h3>
          <p className="mt-2 line-clamp-2 max-w-xl text-xs leading-5 text-white/80 sm:text-sm">{featured.description}</p>
          <div className="mt-5 flex flex-wrap gap-2.5">
            {featured.owned && featured.enabled && featured.openable ? <button type="button" onClick={event => openApp(featured, event)} className="rounded-full bg-white px-5 py-2 text-xs font-extrabold text-slate-950 shadow-lg transition hover:bg-blue-50">Open</button> : renderPrimary(featured)}
            <button type="button" onClick={() => openDetail(featured)} className="rounded-full border border-white/25 bg-white/10 px-5 py-2 text-xs font-extrabold text-white backdrop-blur-md transition hover:bg-white/20">More info</button>
          </div>
        </div>
      </section>}
      <section className="mt-5">
        <div className="mb-3 flex items-center gap-3"><h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">Apps & Modules</h3><span className="text-[10px] text-slate-400">{filteredModules.length}</span><div className="h-px flex-1 bg-slate-900/10" /></div>
        {filteredModules.length ? <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{filteredModules.map(renderTile)}</div> : <EmptyState>No apps or modules match your search.</EmptyState>}
      </section>
      <section className="mt-6">
        <div className="mb-3 flex items-center gap-3"><h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">Implex AI Agents</h3><span className="text-[10px] text-slate-400">{filteredAgents.length} / {agentTotal}</span><div className="h-px flex-1 bg-slate-900/10" /></div>
        {filteredAgents.length ? <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{filteredAgents.map(renderTile)}</div> : <EmptyState>No agents match your search.</EmptyState>}
      </section>
    </>
  );

  const detailStatus = selectedDetail ? (!selectedDetail.owned ? (selectedDetail.price_cents ? `${formatPrice(selectedDetail.price_cents)}${cycleLabel(selectedDetail.billing_cycle)}` : 'Free') : !selectedDetail.enabled ? 'Disabled' : selectedDetail.price_cents ? 'Purchased' : 'Included') : '';
  const detailActions = selectedDetail ? [
    ...(isAdmin && selectedDetail.kind === 'module' && selectedDetail.enabled && selectedDetail.openable ? [{ label: 'Pin to Sidebar', onClick: () => pinApp(selectedDetail) }] : []),
    ...(isAdmin && selectedDetail.owned ? [{ label: selectedDetail.enabled ? 'Disable' : 'Enable', destructive: Boolean(selectedDetail.enabled), onClick: () => selectedDetail.enabled ? setDisableItem(selectedDetail) : changeStatus(selectedDetail, true) }] : []),
    ...(isAdmin ? [{ label: 'Reset Photo', divider: true, onClick: () => resetPhoto(selectedDetail) }] : []),
  ] : [];

  const renderDetail = () => (
    <div className="min-w-0">
      <div className="mb-5 flex flex-wrap items-center justify-end gap-3">
        {selectedDetail && <span className={cn('rounded-full px-3 py-1 text-[10px] font-extrabold', selectedDetail.enabled && selectedDetail.owned ? 'bg-emerald-100 text-emerald-700' : 'glass-panel text-slate-600')}>{detailStatus}</span>}
        {isAdmin && selectedDetail && <ActionMenu label={`Actions for ${selectedDetail.label}`} actions={detailActions} />}
      </div>
      {detailLoading && <LoadingState label="Loading app details…" />}
      {detailError && <ErrorState message={detailError} />}
      {selectedDetail && <article className="min-w-0 space-y-6">
        <header>
          <div className="text-xs font-extrabold text-blue-600">{selectedDetail.publisher}</div>
          <h2 className="mt-1 text-3xl font-extrabold tracking-tight text-navy sm:text-4xl">{selectedDetail.label}</h2>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-500">{selectedDetail.description}</p>
          <div className="mt-5 flex flex-col gap-4 sm:flex-row sm:items-center">
            <AppIconBadge item={selectedDetail} size={72} className="rounded-[20px] ring-4 ring-white/60" />
            <div className="flex max-w-full flex-1 overflow-x-auto rounded-2xl border border-slate-200/60 glass-panel px-2 py-3 backdrop-blur-md">
              <div className="flex min-w-max flex-1 items-stretch justify-around">
                <div className="px-4 text-center"><div className="flex items-center justify-center gap-1 text-sm font-extrabold text-navy">{selectedDetail.rating.toFixed(1)}<Star size={13} className="fill-amber-400 text-amber-400" /></div><div className="mt-1 text-[9px] uppercase tracking-wide text-slate-500">{selectedDetail.rating_count} ratings</div></div>
                <div className="w-px bg-slate-900/10" />
                <div className="px-4 text-center"><div className="text-sm font-extrabold text-navy">{selectedDetail.kind === 'agent' ? 'AI Agent' : selectedDetail.price_cents ? 'Add-on' : selectedDetail.availability === 'preview' ? 'Preview' : 'Core'}</div><div className="mt-1 text-[9px] uppercase tracking-wide text-slate-500">Access</div></div>
                <div className="w-px bg-slate-900/10" />
                <div className="px-4 text-center"><div className="text-sm font-extrabold text-navy">v{selectedDetail.version}</div><div className="mt-1 text-[9px] uppercase tracking-wide text-slate-500">Version</div></div>
                <div className="w-px bg-slate-900/10" />
                <div className="px-4 text-center"><div className="max-w-40 truncate text-sm font-extrabold text-navy">{selectedDetail.usage_label}</div><div className="mt-1 text-[9px] uppercase tracking-wide text-slate-500">Active · {selectedDetail.app_size_label}</div></div>
              </div>
            </div>
          </div>
          <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">
            {renderPrimary(selectedDetail, true)}
            {isAdmin && selectedDetail.owned && selectedDetail.enabled && <button type="button" onClick={() => setDisableItem(selectedDetail)} className="rounded-full border border-rose-200 bg-rose-50/60 px-5 py-2 text-xs font-extrabold text-rose-700 hover:bg-rose-100 sm:flex-1">Disable</button>}
          </div>
          {!selectedDetail.owned && selectedDetail.price_cents > 0 && <p className="mt-2 text-[10px] text-slate-500">{isAdmin ? `Confirm to record ${formatPrice(selectedDetail.price_cents)}${cycleLabel(selectedDetail.billing_cycle)} and enable this add-on.` : 'Your request will be sent to an administrator. No payment is collected in The Hub.'}</p>}
          {selectedDetail.owned && selectedDetail.enabled && !selectedDetail.openable && <p className="mt-2 text-[10px] text-slate-500">Installed. This integration has no live Hub destination yet, so no dead Open button is shown.</p>}
        </header>
        <section>
          <h3 className="mb-3 text-sm font-extrabold text-navy">Preview</h3>
          <div className="flex snap-x snap-mandatory gap-3.5 overflow-x-auto pb-2">
            {selectedDetail.screenshots.map((slide, index) => <div key={`${slide.title}:${index}`} className="w-[220px] shrink-0 snap-start sm:w-[250px]"><h4 className="mb-2 min-h-8 text-xs font-bold leading-4 text-navy">{slide.title}</h4><div className="overflow-hidden rounded-[20px] border border-white/60 glass-panel shadow-sm"><Photo item={selectedDetail} url={slide.image_url} className="h-44 sm:h-48" /><div className="p-3 text-[10px] leading-4 text-slate-500">{slide.caption}</div></div></div>)}
          </div>
        </section>
        <section className="grid grid-cols-1 gap-5 lg:grid-cols-[1.5fr_1fr]">
          <div><h3 className="text-sm font-extrabold text-navy">About this app</h3><p className="mt-2 whitespace-pre-line text-xs leading-6 text-slate-600">{selectedDetail.long_description}</p><h3 className="mt-5 text-sm font-extrabold text-navy">What’s New</h3><p className="mt-2 text-xs leading-5 text-slate-600">{selectedDetail.whats_new}</p></div>
          <div className="glass-recess rounded-2xl p-4"><h3 className="text-sm font-extrabold text-navy">Key Capabilities</h3><ul className="mt-3 space-y-2">{selectedDetail.highlights.filter(Boolean).map(highlight => <li key={highlight} className="flex items-start gap-2 text-xs leading-5 text-slate-600"><Check size={14} className="mt-0.5 shrink-0 text-emerald-600" />{highlight}</li>)}</ul></div>
        </section>
        {selectedDetail.kind === 'agent' && <section className="space-y-3 rounded-[22px] border border-slate-200/70 glass-panel p-4 backdrop-blur-md sm:p-5">
          <div><div className="text-[10px] font-extrabold uppercase tracking-wider text-blue-600">Implex AI Fabric</div><h3 className="mt-1 text-lg font-extrabold text-navy">Trust & Boundary Sheet</h3></div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3"><div className="glass-recess rounded-xl p-3"><div className="text-[9px] font-bold uppercase text-slate-500">Who it is for</div><div className="mt-1 text-xs font-semibold text-navy">{selectedDetail.who_for}</div></div><div className="glass-recess rounded-xl p-3"><div className="text-[9px] font-bold uppercase text-slate-500">What you ask</div><div className="mt-1 text-xs font-semibold text-navy">{selectedDetail.what_you_ask}</div></div><div className="glass-recess rounded-xl p-3"><div className="text-[9px] font-bold uppercase text-slate-500">What you get</div><div className="mt-1 text-xs font-semibold text-navy">{selectedDetail.what_you_get}</div></div></div>
          <div className="rounded-xl border border-rose-200 bg-rose-50/80 p-3 text-xs leading-5 text-rose-800"><strong>What it does NOT do:</strong> {selectedDetail.boundary_not_do}</div>
          <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3 text-xs leading-5 text-amber-800"><strong>Preconditions:</strong> {selectedDetail.preconditions}<br /><strong>What changes:</strong> {selectedDetail.what_changes}</div>
          <div className="text-[10px] leading-5 text-slate-500"><strong className="text-navy">Grounding sources:</strong> {selectedDetail.grounding || 'Live Hub SQLite registers and the stated preconditions.'}</div>
          {selectedDetail.owned && selectedDetail.enabled && <form id="agent-run-console" onSubmit={event => { event.preventDefault(); runAgent(selectedDetail); }} className="scroll-mt-4 rounded-2xl border border-blue-200/70 bg-blue-500/5 p-4"><label htmlFor="agent-run-prompt" className="mb-2 block text-[10px] font-extrabold uppercase tracking-wider text-slate-500">Run Agent console</label><div className="flex flex-col gap-2 sm:flex-row"><input id="agent-run-prompt" value={runPrompt} onChange={event => setRunPrompt(event.target.value)} className={inputCls + ' w-full py-2 text-xs'} placeholder="Ask this agent…" /><button type="submit" disabled={running} className="btn-glass-primary flex shrink-0 items-center justify-center gap-2 rounded-full px-4 py-2 text-xs font-extrabold disabled:opacity-50"><Play size={13} />{running ? 'Running…' : 'Run Agent'}</button></div>{runOut && <div className="mt-3 rounded-xl glass-panel p-3 text-[11px]"><span className="rounded-full bg-navy px-2 py-1 text-[9px] font-bold text-white">{runOut.engine === 'hub-live-engine' ? 'Live Hub Engine' : 'Mistral AI'}</span><div className="mt-2 whitespace-pre-wrap break-words leading-5 text-slate-700">{runOut.reply}</div></div>}</form>}
        </section>}
        <section className="rounded-2xl border border-slate-200/70 glass-panel p-4 text-[11px] leading-5 text-slate-500"><h3 className="text-xs font-extrabold text-navy">App Info & Attribution</h3><div className="mt-2 flex flex-wrap gap-x-4 gap-y-1"><span>{selectedDetail.enabled ? 'Enabled' : 'Disabled'}</span><span>{selectedDetail.owned ? 'Owned' : selectedDetail.price_cents ? `${formatPrice(selectedDetail.price_cents)}${cycleLabel(selectedDetail.billing_cycle)}` : 'Free'}</span><span>{selectedDetail.app_size_label}</span></div>{selectedDetail.cover_image_url && <a href={selectedDetail.cover_credit_url} target="_blank" rel="noreferrer" className="mt-2 inline-block font-semibold text-blue-600 hover:underline">{selectedDetail.cover_credit_name === 'Unsplash' ? 'Photo via Unsplash' : `Photo by ${selectedDetail.cover_credit_name} on Unsplash`}</a>}{isAdmin && selectedDetail.kind === 'module' && selectedDetail.enabled && selectedDetail.openable && <div className="mt-3"><button type="button" onClick={() => pinApp(selectedDetail)} className="rounded-full border border-slate-200 glass-panel px-3 py-1.5 text-[10px] font-bold text-navy hover:border-blue-300">Pin to Sidebar</button></div>}</section>
      </article>}
    </div>
  );

  const qaReport = qaData?.latest || (qaData?.results ? qaData : null);
  const qaSummary = qaReport?.summary || qaData?.summary || {};
  const qaResults = qaReport?.results || qaData?.results || [];
  const qaTotal = Number(qaSummary.total ?? qaResults.length ?? 0);
  const qaPassRate = qaTotal ? Math.round((Number(qaSummary.pass || 0) / qaTotal) * 1000) / 10 : 0;
  const qaVerdict = qaReport?.verdict || qaData?.verdict || 'NOT RUN';
  const qaFailed = qaResults.filter((result: any) => ['FAIL', 'BLOCKED'].includes(result.status));
  const qaManual = qaResults.filter((result: any) => result.status === 'MANUAL_SPOTCHECK');
  const qaPlans = Array.from({ length: 8 }, (_, index) => `TP-${String(index + 1).padStart(2, '0')}`).map(planId => {
    const rows = qaResults.filter((result: any) => result.plan_id === planId);
    return { planId, total: rows.length, pass: rows.filter((result: any) => result.status === 'PASS').length, fail: rows.filter((result: any) => ['FAIL', 'BLOCKED'].includes(result.status)).length, manual: rows.filter((result: any) => result.status === 'MANUAL_SPOTCHECK').length };
  });

  return (
    <div className="min-w-0 space-y-4">
      {selected ? renderDetail() : renderStorefront()}
      {purchaseItem && <Modal title={isAdmin ? `Buy ${purchaseItem.label}?` : `Request ${purchaseItem.label}?`} onClose={() => { if (!purchasing) setPurchaseItem(null); }} footer={<><button type="button" disabled={purchasing} onClick={() => setPurchaseItem(null)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 disabled:opacity-40">Cancel</button><button type="button" disabled={purchasing} onClick={() => completePurchase(purchaseItem)} className="btn-glass-primary px-3 py-1.5 text-xs font-bold disabled:opacity-40">{purchasing ? 'Submitting…' : isAdmin ? `Buy · ${formatPrice(purchaseItem.price_cents)}${cycleLabel(purchaseItem.billing_cycle)}` : 'Request Purchase'}</button></>}><div className="flex items-start gap-3"><AppIconBadge item={purchaseItem} size={56} /><div className="min-w-0"><div className="text-sm font-extrabold text-navy">{purchaseItem.label}</div><div className="mt-1 text-xs leading-5 text-slate-500">{purchaseItem.description}</div></div></div><div className="mt-4 rounded-xl bg-amber-500/10 p-3 text-xs leading-5 text-amber-800">{isAdmin ? `This records a ${formatPrice(purchaseItem.price_cents)}${cycleLabel(purchaseItem.billing_cycle)} purchase and marks the app owned and enabled. No external payment is collected.` : 'No payment is collected. An administrator will review your purchase request.'}</div></Modal>}
      {disableItem && <ConfirmDialog title={`Disable ${disableItem.label}?`} destructive confirmLabel="Disable" message="The app will be disabled and any matching sidebar destination will hide immediately. Its data and purchase state stay intact." onCancel={() => setDisableItem(null)} onConfirm={async () => { const ok = await changeStatus(disableItem, false); if (ok) setDisableItem(null); }} />}
      {qaOpen && <Modal wide title="Run Nightly QA" onClose={() => { if (!qaRunning) setQaOpen(false); }} footer={<><button type="button" onClick={() => setQaOpen(false)} disabled={qaRunning} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 disabled:opacity-40">Close</button><button type="button" onClick={() => runNightly()} disabled={qaRunning || qaLoading} className="btn-glass-primary px-3 py-1.5 text-xs font-bold disabled:opacity-40">{qaRunning ? 'Running Nightly Suite…' : 'Run Nightly Suite Now'}</button></>}>
        {qaError && <div className="mb-3"><ErrorState message={qaError} /></div>}
        {qaLoading ? <LoadingState label="Loading latest nightly report…" /> : <div className="space-y-4" aria-live="polite">
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200/70 glass-panel p-4"><div><div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Pass rate</div><div className="text-2xl font-extrabold text-navy">{qaPassRate}%</div></div><span className={cn('rounded-full px-3 py-1 text-xs font-extrabold', qaVerdict === 'GO' ? 'bg-emerald-100 text-emerald-800' : qaVerdict === 'NO-GO' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800')}>{qaVerdict}</span><div className="ml-auto text-right text-[11px] text-slate-500">{qaTotal} cases · {Number(qaSummary.pass || 0)} PASS · {Number(qaSummary.fail || 0)} FAIL · {Number(qaSummary.blocked || 0)} BLOCKED · {Number(qaSummary.manual_spotcheck || 0)} MANUAL_SPOTCHECK</div></div>
          {qaRunning && <LoadingState label="Running isolated backend, workflow, and frontend checks on port 8099…" />}
          {!qaReport && !qaRunning ? <EmptyState>No nightly report has been saved yet. Run the suite to create the first report.</EmptyState> : qaReport && <>
            <section><h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">TP-01–TP-08 breakdown</h3><div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{qaPlans.map(plan => <div key={plan.planId} className="glass-recess rounded-xl p-2.5"><div className="text-xs font-bold text-navy">{plan.planId}</div><div className="mt-1 text-[11px] text-slate-600">{plan.pass}/{plan.total} PASS</div>{plan.fail > 0 && <div className="text-[10px] font-semibold text-rose-700">{plan.fail} failed/blocked</div>}{plan.manual > 0 && <div className="text-[10px] font-semibold text-amber-700">{plan.manual} manual</div>}</div>)}</div></section>
            <section className="grid grid-cols-1 gap-3 sm:grid-cols-2"><div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3"><h3 className="text-xs font-bold text-rose-800">Failed or blocked case IDs</h3><p className="mt-1 break-words text-[11px] text-rose-700">{qaFailed.length ? qaFailed.map((result: any) => result.id).join(', ') : 'None'}</p></div><div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3"><h3 className="text-xs font-bold text-amber-800">Manual spotcheck IDs</h3><p className="mt-1 break-words text-[11px] text-amber-700">{qaManual.length ? qaManual.map((result: any) => result.id).join(', ') : 'None'}</p></div></section>
            <div className="text-[10px] text-slate-500">UI mode: {qaReport.ui?.mode || qaData?.ui?.mode || 'Not reported'} · Reports: <span className="break-all">{qaData?.directory || qaReport.workbook?.source || ''}</span></div>
          </>}
          {(qaData?.recent_runs || []).length > 0 && <section><h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">Recent runs</h3><div className="max-h-40 space-y-1 overflow-y-auto">{qaData.recent_runs.map((run: any) => <div key={run.filename} className="flex flex-wrap items-center gap-2 rounded-lg glass-panel px-2.5 py-1.5 text-[11px]"><span className="font-semibold text-navy">{run.filename}</span><span className={cn('rounded-full px-2 py-0.5 text-[9px] font-bold', run.verdict === 'GO' ? 'bg-emerald-100 text-emerald-700' : run.verdict === 'NO-GO' ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-700')}>{run.verdict}</span><span className="ml-auto text-slate-500">{run.summary?.pass || 0}/{run.summary?.total || 0} PASS</span></div>)}</div></section>}
        </div>}
      </Modal>}
    </div>
  );
}
