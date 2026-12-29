import { useCallback, useEffect, useState } from 'react';
import { Package, Play, Search, Star } from 'lucide-react';
import { api } from '../../lib/api';
import { downloadTextToHub } from '../../lib/fileExport';
import { cn } from '../../utils';
import { useHub } from '../../store/HubContext';
import { Card, EmptyState, ErrorState, LoadingState, inputCls } from '../ui';
import { ConfirmDialog, Modal, useToast } from '../Dialog';
import RowActionMenu, { type RowAction } from '../RowActionMenu';

function Squircle({ from, to, size = 48 }: { from: string; to: string; size?: number }) {
  return <span className="flex shrink-0 items-center justify-center rounded-[13px] text-white" style={{ width: size, height: size, background: `linear-gradient(145deg, ${from}, ${to})` }}><Package size={size * 0.5} aria-hidden="true" /></span>;
}

export default function AppStoreView() {
  const toast = useToast();
  const { dispatch } = useHub();
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [category, setCategory] = useState('Discover');
  const [phase, setPhase] = useState('All');
  const [query, setQuery] = useState('');
  const [detail, setDetail] = useState<any | null>(null);
  const [runPrompt, setRunPrompt] = useState('');
  const [runOut, setRunOut] = useState<any>(null);
  const [running, setRunning] = useState(false);
  const [uninstall, setUninstall] = useState(false);

  const load = useCallback(() => api<any>('/app-store').then(setData).catch(reason => setError(String(reason))), []);
  useEffect(() => {
    load();
    const changed = () => load();
    window.addEventListener('hub:modules-changed', changed);
    return () => window.removeEventListener('hub:modules-changed', changed);
  }, [load]);

  if (!data) return error ? <ErrorState message={error} /> : <LoadingState label="Loading App Store…" />;
  const agents = data.agents || [];
  const modules = data.modules || [];
  const installed = category.startsWith('Installed');
  const isAdmin = Boolean(data.is_admin);
  const agentTotal = data.counts?.agents_total ?? agents.length;
  const categories = ['Discover', 'Hub Modules', 'Milestone Hub', 'Program Intelligence', 'Knowledge Management', 'Delivery Acceleration', 'Change & Adoption', 'Template Governance', 'Explore Compression', 'Wave Accelerator', `Installed (${data.counts?.total_installed ?? 0})`];
  const phases = [
    { id: 'All', label: `All (${agentTotal})` },
    { id: 'Phase 1', label: `Phase 1 (${agents.filter((agent: any) => agent.phase === 'Phase 1').length})` },
    { id: 'Phase 2', label: `Phase 2 (${agents.filter((agent: any) => agent.phase === 'Phase 2').length})` },
    { id: 'Component', label: `Components (${agents.filter((agent: any) => agent.phase === 'Component').length})` },
    { id: 'Anchors', label: `★ Anchors (${agents.filter((agent: any) => agent.is_anchor).length})` },
  ];
  const filteredAgents = agents.filter((agent: any) => {
    if (installed && !agent.enabled) return false;
    if (!installed && category !== 'Discover' && category !== 'Hub Modules' && agent.fabric_group !== category) return false;
    if (phase === 'Anchors' && !agent.is_anchor) return false;
    if (['Phase 1', 'Phase 2', 'Component'].includes(phase) && agent.phase !== phase) return false;
    return !query || `${agent.name} ${agent.tagline}`.toLowerCase().includes(query.toLowerCase());
  });
  const filteredModules = modules.filter((module: any) => (category === 'Discover' || category === 'Hub Modules' || installed) && (!installed || module.enabled) && (!query || `${module.label} ${module.tagline}`.toLowerCase().includes(query.toLowerCase())));
  const showModules = category === 'Discover' || category === 'Hub Modules' || installed;
  const showAgents = category !== 'Hub Modules';

  const openDetail = (item: any) => {
    setDetail(item);
    setRunPrompt(item.what_you_ask || '');
    setRunOut(null);
    setUninstall(false);
  };
  const openModule = (item: any) => {
    if (item.route_view) {
      dispatch({ type: 'setView', view: item.route_view });
      setDetail(null);
    }
  };
  const toggle = async (kind: 'module' | 'agent', item: any, enabled: boolean) => {
    if (!isAdmin) {
      toast.push('error', 'Admin only');
      return false;
    }
    try {
      if (kind === 'module') await api('/modules/toggle', 'POST', { id: item.name, enabled });
      else await api('/agents/toggle', 'POST', { name: item.name, enabled });
      window.dispatchEvent(new Event('hub:modules-changed'));
      window.dispatchEvent(new Event('hub:menu-changed'));
      toast.push('success', `${enabled ? 'Installed' : 'Uninstalled'} ${kind === 'module' ? item.label : item.name}`);
      await load();
      return true;
    } catch (reason) {
      toast.push('error', String(reason));
      return false;
    }
  };
  const runAgent = async (item: any, prompt?: string) => {
    let candidate = item;
    if (!candidate.enabled) {
      if (!isAdmin) {
        toast.push('info', 'Install is admin-only');
        return;
      }
      const installedOk = await toggle('agent', candidate, true);
      if (!installedOk) return;
      candidate = { ...candidate, enabled: true };
    }
    setDetail(candidate);
    setRunPrompt(prompt ?? candidate.what_you_ask ?? '');
    setRunning(true);
    setRunOut(null);
    try {
      const result = await api<any>('/agents/run', 'POST', { name: candidate.name, prompt: prompt || candidate.what_you_ask });
      setRunOut(result);
    } catch (reason) { toast.push('error', String(reason)); } finally { setRunning(false); }
  };
  const exportAgents = async () => {
    try {
      const payload = await api<any>('/agents/export');
      await downloadTextToHub('implex-agents.json', JSON.stringify(payload, null, 2), 'application/json;charset=utf-8');
    } catch (reason) { toast.push('error', String(reason)); }
  };
  const actionsFor = (item: any, isAgent: boolean): RowAction[] => [
    { label: 'View Details', onClick: () => openDetail(item) },
    ...(isAgent ? [{ label: item.enabled ? 'Run Agent' : 'Install & Run', onClick: () => runAgent(item) }] : item.route_view ? [{ label: 'Open', onClick: () => openModule(item) }] : []),
    ...(isAdmin ? [{ label: item.enabled ? 'Uninstall' : 'Install', destructive: item.enabled, divider: true, onClick: () => toggle(isAgent ? 'agent' : 'module', item, !item.enabled) }] : []),
  ];

  return (
    <div className="min-w-0 space-y-4">
      {error && <ErrorState message={error} />}
      <div className="flex flex-wrap items-center gap-2"><div><h2 className="text-lg font-extrabold text-navy">Hub App Store</h2><div className="text-[11px] text-slate-500">Hub modules & {agentTotal} canonical Implex agents</div></div><span className="flex-1" /><div className="relative min-w-0"><Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input aria-label="Search App Store" value={query} onChange={event => setQuery(event.target.value)} placeholder={`Search modules & ${agentTotal} agents…`} className={inputCls + ' w-full py-1.5 pl-8 text-xs sm:w-64'} /></div><RowActionMenu label="App Store actions" actions={[
        ...(isAdmin ? [{ label: 'Install All Phase 1 Agents', onClick: async () => { for (const agent of agents.filter((item: any) => item.phase === 'Phase 1' && !item.enabled)) await toggle('agent', agent, true); } }, { label: 'Install All Milestone Hub Agents', onClick: async () => { for (const agent of agents.filter((item: any) => item.fabric_group === 'Milestone Hub' && !item.enabled)) await toggle('agent', agent, true); } }] : []),
        { label: 'Export Agents JSON', divider: isAdmin, onClick: exportAgents },
        { label: 'Refresh Catalog', onClick: load },
      ]} /></div>
      <div className="flex max-w-full gap-1.5 overflow-x-auto pb-1">{categories.map(item => <button type="button" key={item} aria-pressed={category === item} onClick={() => setCategory(item)} className={cn('glass-panel shrink-0 rounded-full px-3 py-1.5 text-[11px] font-bold', category === item && 'btn-glass-primary text-white')}>{item}</button>)}</div>
      {category !== 'Hub Modules' && <div className="flex max-w-full gap-1.5 overflow-x-auto">{phases.map(item => <button type="button" key={item.id} aria-pressed={phase === item.id} onClick={() => setPhase(item.id)} className={cn('btn-glass shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold', phase === item.id && 'bg-blue-500/15 text-blue-700')}>{item.label}</button>)}</div>}
      {category === 'Discover' && !query && <Card className="overflow-hidden p-0"><div className="flex flex-col gap-3 p-5 md:flex-row" style={{ background: 'linear-gradient(120deg, rgba(56,189,248,0.35), rgba(37,99,235,0.45))' }}><div className="flex-1 text-white"><div className="text-[10px] font-bold uppercase tracking-widest text-white/70">Featured Module</div><div className="text-xl font-extrabold">Weekly Status Reports</div><div className="max-w-md text-xs text-white/80">One-page executive status with live Hub RAG and PowerPoint export.</div><button type="button" onClick={() => dispatch({ type: 'setView', view: 'status_reports' })} className="mt-3 rounded-full bg-white px-4 py-1.5 text-xs font-bold text-navy">Open</button></div></div></Card>}
      {showModules && filteredModules.length > 0 && <section><div className="mb-2 flex items-center"><div className="text-xs font-bold uppercase text-slate-500">Hub Modules & Integrations</div>{category === 'Discover' && <button type="button" onClick={() => setCategory('Hub Modules')} className="ml-auto rounded text-[10px] font-bold text-blue-600">See All →</button>}</div><div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-4">{filteredModules.map((module: any) => <Card key={module.name} className="min-w-0 p-4"><div className="flex items-start gap-3"><Squircle from={module.accent_from} to={module.accent_to} /><div className="min-w-0 flex-1"><button type="button" onClick={() => openDetail(module)} className="block max-w-full truncate text-left text-sm font-bold text-navy">{module.label}</button><div className="line-clamp-2 text-[11px] text-slate-500">{module.tagline}</div></div><RowActionMenu label={`Actions for ${module.label}`} actions={actionsFor(module, false)} /></div><div className="mt-3 flex items-center gap-2"><span className={cn('rounded-full px-2 py-0.5 text-[9px] font-bold', module.availability === 'preview' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-500')}>{module.availability === 'preview' ? 'Preview' : 'Hub Module'}</span><span className="flex-1" />{module.enabled ? <button type="button" onClick={() => openModule(module)} className="rounded-full bg-blue-500/15 px-3 py-1 text-[11px] font-bold text-blue-700">Open</button> : module.availability === 'preview' ? <span className="rounded-full bg-amber-100 px-3 py-1 text-[11px] font-bold text-amber-700">Preview</span> : isAdmin ? <button type="button" onClick={() => toggle('module', module, true)} className="btn-glass-primary rounded-full px-3 py-1 text-[11px] font-bold">Get</button> : null}</div></Card>)}</div></section>}
      {showAgents && <section><div className="mb-2 flex items-center"><div className="text-xs font-bold uppercase text-slate-500">{category === 'Discover' ? 'Implex Agents' : category}</div></div>{filteredAgents.length === 0 ? <EmptyState>No agents match these filters.</EmptyState> : <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-4">{filteredAgents.map((agent: any) => <Card key={agent.name} className="min-w-0 p-4"><div className="flex items-start gap-3"><Squircle from={agent.accent_from} to={agent.accent_to} /><div className="min-w-0 flex-1"><button type="button" onClick={() => openDetail(agent)} className="flex max-w-full items-center gap-1 truncate text-left text-sm font-bold text-navy">{agent.is_anchor && <Star size={11} className="shrink-0 fill-amber-400 text-amber-400" />}<span className="truncate">{agent.name}</span></button><div className="line-clamp-2 text-[11px] text-slate-500">{agent.tagline}</div></div><RowActionMenu label={`Actions for ${agent.name}`} actions={actionsFor(agent, true)} /></div><div className="mt-3 flex items-center gap-2"><span className="rounded-full bg-slate-100 px-2 py-0.5 text-[9px] font-bold text-slate-500">{agent.is_anchor ? '★ Anchor · ' : ''}{agent.phase} · {agent.release_tag}</span><span className="flex-1" />{agent.enabled ? <button type="button" onClick={() => runAgent(agent)} disabled={running} className="flex items-center gap-1 rounded-full bg-blue-500/15 px-3 py-1 text-[11px] font-bold text-blue-700 disabled:opacity-40"><Play size={10} />Run</button> : isAdmin ? <button type="button" onClick={() => toggle('agent', agent, true)} className="btn-glass-primary rounded-full px-3 py-1 text-[11px] font-bold">Get</button> : null}</div></Card>)}</div>}</section>}
      {detail && <Modal wide title={detail.label || detail.name} onClose={() => setDetail(null)} footer={<><button type="button" onClick={() => setDetail(null)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">Close</button>{detail.fabric_group ? <>{isAdmin && <button type="button" onClick={() => detail.enabled ? setUninstall(true) : toggle('agent', detail, true).then(ok => { if (ok) setDetail({ ...detail, enabled: !detail.enabled }); })} className={detail.enabled ? 'rounded-lg bg-rose-500 px-3 py-1.5 text-xs font-semibold text-white' : 'btn-glass-primary px-3 py-1.5 text-xs font-bold'}>{detail.enabled ? 'Uninstall' : 'Install'}</button>}<button type="button" disabled={running} onClick={() => runAgent(detail, runPrompt)} className="btn-glass-primary px-3 py-1.5 text-xs font-bold">{running ? 'Running…' : 'Run Agent'}</button></> : detail.route_view && <button type="button" onClick={() => openModule(detail)} className="btn-glass-primary px-3 py-1.5 text-xs font-bold">Open</button>}</>}>
        <div className="flex items-start gap-4"><Squircle from={detail.accent_from || '#2563EB'} to={detail.accent_to || '#1E40AF'} size={64} /><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">{detail.fabric_group && <span className="rounded-full bg-navy/10 px-2 py-0.5 text-navy">{detail.fabric_group}</span>}{detail.phase && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-500">{detail.phase} · {detail.release_tag}</span>}{detail.is_anchor && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-700">★ Anchor</span>}</div><div className="mt-1 text-sm text-slate-600">{detail.tagline || detail.description}</div></div></div>
        {detail.fabric_group && <div className="mt-4 space-y-2 text-xs"><div className="grid grid-cols-1 gap-2 sm:grid-cols-3"><div className="glass-recess rounded-xl p-2.5"><div className="text-[9px] font-bold uppercase text-slate-500">Who it is for</div><div className="mt-0.5 font-semibold">{detail.who_for}</div></div><div className="glass-recess rounded-xl p-2.5"><div className="text-[9px] font-bold uppercase text-slate-500">What you ask</div><div className="mt-0.5 font-semibold">{detail.what_you_ask}</div></div><div className="glass-recess rounded-xl p-2.5"><div className="text-[9px] font-bold uppercase text-slate-500">What you get back</div><div className="mt-0.5 font-semibold">{detail.what_you_get}</div></div></div><div className="rounded-xl border border-rose-200 bg-rose-50 p-2.5"><b className="text-rose-700">Trust boundary — what it does NOT do:</b> {detail.boundary_not_do}</div><div className="rounded-xl border border-amber-200 bg-amber-50 p-2.5"><b className="text-amber-700">Preconditions:</b> {detail.preconditions} · <b>What changes:</b> {detail.what_changes}</div><form onSubmit={event => { event.preventDefault(); runAgent(detail, runPrompt); }} className="rounded-xl border border-slate-200 p-3"><label htmlFor="agent-run-prompt" className="mb-1 block text-[10px] font-bold uppercase text-slate-500">Run Agent console</label><div className="flex flex-col gap-2 sm:flex-row"><input id="agent-run-prompt" value={runPrompt} onChange={event => setRunPrompt(event.target.value)} className={inputCls + ' w-full py-1.5 text-xs'} /><button type="submit" disabled={running} className="btn-glass-primary shrink-0 px-3 py-1.5 text-xs font-bold">{running ? 'Running…' : 'Run Agent'}</button></div>{runOut && <div className="mt-2 rounded-lg bg-slate-50 p-2.5 text-[11px]"><span className="rounded-full bg-navy px-1.5 py-0.5 text-[9px] font-bold text-white">{runOut.engine === 'hub-live-engine' ? 'Live Hub Engine' : 'Mistral AI'}</span><div className="mt-1 whitespace-pre-wrap break-words">{runOut.reply}</div></div>}</form></div>}
      </Modal>}
      {uninstall && detail && <ConfirmDialog title={`Uninstall ${detail.name}?`} destructive confirmLabel="Uninstall" message="This disables the agent; its data stays." onCancel={() => setUninstall(false)} onConfirm={async () => { const ok = await toggle('agent', detail, false); if (ok) { setUninstall(false); setDetail(null); } }} />}
    </div>
  );
}
