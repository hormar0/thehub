import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { Card, inputCls } from '../ui';
import { cn } from '../../utils';
import { Modal, ConfirmDialog, useToast } from '../Dialog';
import RowActionMenu, { RowAction } from '../RowActionMenu';
import { useHub } from '../../store/HubContext';
import { Play, Search, Star } from 'lucide-react';

const LAYER_ICONS: Record<string, string> = { 'Program Intelligence': 'pulse', 'Knowledge Management': 'book', 'Delivery Acceleration': 'rocket', 'Change & Adoption': 'users', 'Template Governance': 'award', 'Milestone Hub': 'gauge', 'Explore Compression': 'bar-chart', 'Wave Accelerator': 'package' };
const MOD_ICONS: Record<string, string> = { clipboard: 'clipboard', map: 'map', clock: 'clock', users: 'users', flag: 'flag', alert: 'alert', piggy: 'piggy', layers: 'layers', invoice: 'file' };

function Squircle({ from, to, icon, size = 48 }: { from: string; to: string; icon: string; size?: number }) {
  const paths: Record<string, string> = { pulse: 'M3 12h4l2-6 4 12 2-6h6', book: 'M4 5a2 2 0 012-2h14v18H6a2 2 0 01-2-2z', rocket: 'M5 15c-1 3-1 4-1 4s1 0 4-1M9 13l-3 3m6-10c4-2 8-2 10 0-2 2-2 6 0 10l-7 7-6-6z', users: 'M16 19c0-2-2-4-4-4s-4 2-4 4m8-8a3 3 0 100-6 3 3 0 000 6zM6 19c0-2 1.5-3.5 3-3.5S12 17 12 19', flag: 'M5 21V4m0 1h12l-2 4 2 4H5', alert: 'M12 3l10 18H2zM12 10v5m0 3v.5', piggy: 'M5 11a7 7 0 0114 0v3a3 3 0 01-3 3H8a3 3 0 01-3-3zM3 11h2m14 0h2', layers: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5', file: 'M6 2h9l5 5v15H6z', map: 'M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2z', clock: 'M12 21a9 9 0 100-18 9 9 0 000 18zm0-14v5l3 3', gauge: 'M12 15l4-6a9 9 0 10-8 0z', 'bar-chart': 'M5 20V10m7 10V4m7 16v-7', package: 'M3 8l9-5 9 5v8l-9 5-9-5zM3 8l9 5 9-5M12 13v8', search: 'M11 18a7 7 0 100-14 7 7 0 000 14zm10 3l-4-4', check: 'M4 12l5 5L20 6' };
  return (
    <span className="flex shrink-0 items-center justify-center rounded-[13px] text-white" style={{ width: size, height: size, background: `linear-gradient(145deg, ${from}, ${to})`, boxShadow: 'inset 0 1.5px 1px rgba(255,255,255,0.55), 0 6px 14px -4px rgba(15,35,75,0.35)' }}>
      <svg viewBox="0 0 24 24" width={size * 0.5} height={size * 0.5} fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={paths[icon] || paths.pulse} /></svg>
    </span>
  );
}

export default function AppStoreView() {
  const toast = useToast();
  const { dispatch } = useHub();
  const [d, setD] = useState<any>(null);
  const [cat, setCat] = useState('Discover');
  const [phase, setPhase] = useState('All (38)');
  const [q, setQ] = useState('');
  const [detail, setDetail] = useState<any | null>(null);
  const [runPrompt, setRunPrompt] = useState('');
  const [runOut, setRunOut] = useState<any>(null);
  const [running, setRunning] = useState(false);
  const [uninstall, setUninstall] = useState(false);
  const load = () => api<any>('/app-store').then(setD).catch(() => {});
  useEffect(() => { load(); }, []);
  useEffect(() => { const h = () => load(); window.addEventListener('hub:modules-changed', h); return () => window.removeEventListener('hub:modules-changed', h); }, []);
  if (!d) return <div className="text-sm text-slate-400">Loading App Store…</div>;
  const agents = d.agents || [];
  const mods = d.modules || [];
  const cats = ['Discover', 'Hub Modules', 'Milestone Hub', 'Program Intelligence', 'Knowledge Management', 'Delivery Acceleration', 'Change & Adoption', 'Template Governance', 'Explore Compression', 'Wave Accelerator', `Installed (${d.counts.total_installed})`];
  const phases = ['All (38)', 'Phase 1 (12)', 'Phase 2 (13)', 'Components (13)', '★ Anchors (5)'];
  const isAdmin = d.is_admin;
  const filteredAgents = agents.filter((a: any) => {
    if (cat !== 'Discover' && cat !== 'Installed' && a.fabric_group !== cat && !(cat === 'Milestone Hub' && a.fabric_group === 'Milestone Hub')) return false;
    if (cat === 'Installed' && !a.enabled) return false;
    if (phase === 'Phase 1 (12)' && a.phase !== 'Phase 1') return false;
    if (phase === 'Phase 2 (13)' && a.phase !== 'Phase 2') return false;
    if (phase === 'Components (13)' && a.phase !== 'Component') return false;
    if (phase === '★ Anchors (5)' && !a.is_anchor) return false;
    if (q && !(`${a.name} ${a.tagline}`.toLowerCase().includes(q.toLowerCase()))) return false;
    return true;
  });
  const filteredMods = mods.filter((m: any) => (cat === 'Discover' || cat === 'Hub Modules' || (cat === 'Installed' && m.enabled)) && (!q || `${m.label} ${m.tagline}`.toLowerCase().includes(q.toLowerCase())));
  const toggle = async (kind: 'module' | 'agent', item: any, enabled: boolean) => {
    if (!isAdmin) { toast.push('error', 'Admin only'); return; }
    if (kind === 'module') await api('/modules/toggle', 'POST', { id: item.name, enabled });
    else await api('/agents/toggle', 'POST', { name: item.name, enabled });
    window.dispatchEvent(new Event('hub:modules-changed')); window.dispatchEvent(new Event('hub:menu-changed'));
    toast.push('success', `${enabled ? 'Installed' : 'Uninstalled'} ${kind === 'module' ? item.label : item.name}`);
    load();
  };
  const run = async () => {
    setRunning(true); setRunOut(null);
    try { setRunOut(await api<any>('/agents/run', 'POST', { name: detail.name, prompt: runPrompt || detail.what_you_ask })); }
    catch (e: any) { toast.push('error', String(e)); }
    setRunning(false);
  };
  const open = (item: any) => { if (item.route_view) dispatch({ type: 'setView', view: item.route_view as any }); };
  const cardActions = (item: any, isAgent: boolean): RowAction[] => [
    { label: 'View Details', onClick: () => { setDetail(item); setRunPrompt(item.what_you_ask || ''); setRunOut(null); setUninstall(false); } },
    ...(isAgent ? [{ label: item.enabled ? 'Run Agent' : 'Install & Run', onClick: () => { setDetail(item); setRunPrompt(item.what_you_ask || ''); if (!item.enabled) toggle('agent', item, true); else setTimeout(run, 300); } }] : item.route_view ? [{ label: 'Open', onClick: () => open(item) }] : []),
    { divider: true, label: '', onClick: () => {} },
    ...(isAdmin ? [{ label: item.enabled ? 'Uninstall' : 'Install', destructive: item.enabled, onClick: () => toggle(isAgent ? 'agent' : 'module', item, !item.enabled) }] : []),
  ];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div><h2 className="text-lg font-extrabold text-navy">Hub App Store</h2><div className="text-[11px] text-slate-500">Hub modules, Implex AI Fabric (25) & governance components (13)</div></div>
        <span className="flex-1" />
        <div className="relative"><Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search modules & 38 Implex agents…" className={inputCls + ' w-64 py-1.5 pl-8 text-xs'} /></div>
        <RowActionMenu actions={isAdmin ? [
          { label: 'Install All Phase 1 Agents (12)', onClick: async () => { for (const a of agents.filter((x: any) => x.phase === 'Phase 1' && !x.enabled)) await api('/agents/toggle', 'POST', { name: a.name, enabled: true }); load(); toast.push('success', 'Phase 1 agents installed'); } },
          { label: 'Install All Milestone Hub Agents (5)', onClick: async () => { for (const a of agents.filter((x: any) => x.fabric_group === 'Milestone Hub' && !x.enabled)) await api('/agents/toggle', 'POST', { name: a.name, enabled: true }); load(); toast.push('success', 'Milestone Hub agents installed'); } },
          { divider: true, label: '', onClick: () => {} },
          { label: 'Refresh Catalog', onClick: load },
        ] : [{ label: 'Refresh Catalog', onClick: load }]} />
      </div>
      <div className="flex gap-1.5 overflow-x-auto pb-1">{cats.map(c => <button key={c} onClick={() => setCat(c)} className={cn('glass-panel shrink-0 rounded-full px-3 py-1.5 text-[11px] font-bold', cat === c && 'btn-glass-primary text-white')}>{c}</button>)}</div>
      {cat !== 'Hub Modules' && <div className="flex gap-1.5 overflow-x-auto">{phases.map(p => <button key={p} onClick={() => setPhase(p)} className={cn('btn-glass shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold', phase === p && '!bg-blue-500/15 !text-[#2563EB]')}>{p}</button>)}</div>}
      {cat === 'Discover' && !q && (
        <Card className="overflow-hidden p-0">
          <div className="flex flex-col gap-3 p-5 md:flex-row" style={{ background: 'linear-gradient(120deg, rgba(56,189,248,0.35), rgba(37,99,235,0.45))' }}>
            <div className="flex-1 text-white">
              <div className="text-[10px] font-bold uppercase tracking-widest text-white/70">Featured Module</div>
              <div className="text-xl font-extrabold">Weekly Status Reports</div>
              <div className="max-w-md text-xs text-white/80">1-page executive status with live Hub RAG & PPT export. ★ Anchor agent: Program Pulse.</div>
              <div className="mt-3 flex gap-2">
                <button onClick={() => dispatch({ type: 'setView', view: 'status_reports' })} className="rounded-full bg-white px-4 py-1.5 text-xs font-bold text-navy">Open</button>
              </div>
            </div>
            <div className="glass-panel hidden w-56 shrink-0 rounded-2xl p-3 text-navy md:block">
              <div className="text-[10px] font-bold uppercase text-slate-400">1-page slide preview</div>
              <div className="mt-1 h-24 rounded-lg bg-navy p-2"><div className="text-[10px] font-bold text-white">Weekly Status Report</div><div className="mt-1 inline-block rounded-full bg-emerald-400 px-1.5 py-0.5 text-[8px] font-bold text-emerald-950">GREEN</div></div>
            </div>
          </div>
        </Card>
      )}
      {(cat === 'Discover' || cat === 'Hub Modules') && filteredMods.length > 0 && (
        <div>
          <div className="mb-2 flex items-center"><div className="text-xs font-bold uppercase text-slate-400">Hub Modules & Integrations</div>{cat === 'Discover' && <button onClick={() => setCat('Hub Modules')} className="ml-auto text-[10px] font-bold text-blue-600">See All →</button>}</div>
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-4">{filteredMods.map((m: any) => (
            <Card key={m.name} className="p-4">
              <div className="flex items-start gap-3">
                <Squircle from={m.accent_from} to={m.accent_to} icon={MOD_ICONS[m.icon_key] || 'layers'} />
                <div className="min-w-0 flex-1"><div className="truncate text-sm font-bold text-navy">{m.label}</div><div className="line-clamp-2 text-[11px] text-slate-500">{m.tagline}</div></div>
                <RowActionMenu actions={cardActions(m, false)} />
              </div>
              <div className="mt-3 flex items-center gap-2">
                <span className={cn('rounded-full px-2 py-0.5 text-[9px] font-bold', m.availability === 'preview' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-500')}>{m.availability === 'preview' ? 'Preview' : 'Hub Module'}</span>
                <span className="flex-1" />
                {m.enabled ? <button onClick={() => open(m)} className="rounded-full bg-blue-500/15 px-3 py-1 text-[11px] font-bold text-[#2563EB]">Open</button>
                  : m.availability === 'preview' ? <span className="rounded-full bg-amber-100 px-3 py-1 text-[11px] font-bold text-amber-700">Preview</span>
                  : <button onClick={() => toggle('module', m, true)} className="btn-glass-primary rounded-full px-3 py-1 text-[11px] font-bold">Get</button>}
              </div>
            </Card>
          ))}</div>
        </div>
      )}
      {filteredAgents.length > 0 && (
        <div>
          <div className="mb-2 flex items-center"><div className="text-xs font-bold uppercase text-slate-400">{cat === 'Discover' ? 'Implex Agents' : cat}</div>{cat === 'Discover' && <button onClick={() => setCat('Milestone Hub')} className="ml-auto text-[10px] font-bold text-blue-600">See All →</button>}</div>
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-4">{filteredAgents.map((a: any) => (
            <Card key={a.name} className="cursor-pointer p-4 hover:border-blue-300" onClick={() => { setDetail(a); setRunPrompt(a.what_you_ask || ''); setRunOut(null); setUninstall(false); }}>
              <div className="flex items-start gap-3">
                <Squircle from={a.accent_from} to={a.accent_to} icon={LAYER_ICONS[a.fabric_group] || 'pulse'} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1 truncate text-sm font-bold text-navy">{a.is_anchor && <Star size={11} className="fill-amber-400 text-amber-400" />}{a.name}</div>
                  <div className="line-clamp-2 text-[11px] text-slate-500">{a.tagline}</div>
                </div>
                <div onClick={e => e.stopPropagation()}><RowActionMenu actions={cardActions(a, true)} /></div>
              </div>
              <div className="mt-3 flex items-center gap-2">
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[9px] font-bold text-slate-500">{a.is_anchor ? '★ Anchor' : ''} {a.phase} · {a.release_tag}</span>
                <span className="flex-1" />
                {a.enabled ? <button onClick={e => { e.stopPropagation(); setDetail(a); setRunPrompt(a.what_you_ask || ''); }} className="flex items-center gap-1 rounded-full bg-blue-500/15 px-3 py-1 text-[11px] font-bold text-[#2563EB]"><Play size={10} /> Run</button>
                  : <button onClick={e => { e.stopPropagation(); toggle('agent', a, true); }} className="btn-glass-primary rounded-full px-3 py-1 text-[11px] font-bold">Get</button>}
              </div>
            </Card>
          ))}</div>
        </div>
      )}
      {detail && (
        <Modal wide title={detail.label || detail.name} onClose={() => setDetail(null)}
          footer={<>
            <button onClick={() => setDetail(null)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">Close</button>
            {detail.fabric_group ? (detail.enabled
              ? <button onClick={() => { setUninstall(true); }} className="rounded-lg bg-rose-500 px-3 py-1.5 text-xs font-semibold text-white">Uninstall</button>
              : <button onClick={() => { toggle('agent', detail, true); setDetail({ ...detail, enabled: true }); }} className="btn-glass-primary px-3 py-1.5 text-xs font-bold">Get</button>)
            : detail.route_view && <button onClick={() => { open(detail); setDetail(null); }} className="btn-glass-primary px-3 py-1.5 text-xs font-bold">Open</button>}
          </>}>
          <div className="flex items-start gap-4">
            <Squircle from={detail.accent_from || '#2563EB'} to={detail.accent_to || '#1E40AF'} icon={LAYER_ICONS[detail.fabric_group] || MOD_ICONS[detail.icon_key] || 'pulse'} size={64} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                {detail.fabric_group && <span className="rounded-full bg-navy/10 px-2 py-0.5 text-navy">{detail.fabric_group}</span>}
                {detail.phase && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-500">{detail.phase} · {detail.release_tag}</span>}
                {detail.is_anchor && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-700">★ Anchor</span>}
              </div>
              <div className="mt-1 text-sm text-slate-600">{detail.tagline || detail.description}</div>
            </div>
          </div>
          {detail.fabric_group && (
            <div className="mt-4 space-y-2 text-xs">
              <div className="grid grid-cols-3 gap-2">
                <div className="glass-recess rounded-xl p-2.5"><div className="text-[9px] font-bold uppercase text-slate-400">Who it is for</div><div className="mt-0.5 font-semibold">{detail.who_for}</div></div>
                <div className="glass-recess rounded-xl p-2.5"><div className="text-[9px] font-bold uppercase text-slate-400">What you ask</div><div className="mt-0.5 font-semibold">{detail.what_you_ask}</div></div>
                <div className="glass-recess rounded-xl p-2.5"><div className="text-[9px] font-bold uppercase text-slate-400">What you get back</div><div className="mt-0.5 font-semibold">{detail.what_you_get}</div></div>
              </div>
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-2.5"><b className="text-rose-700">What it does NOT do (human-in-the-loop boundary):</b> {detail.boundary_not_do}</div>
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-2.5"><b className="text-amber-700">Preconditions:</b> {detail.preconditions} · <b>What changes:</b> {detail.what_changes}</div>
              {detail.enabled && (
                <div className="rounded-xl border border-slate-200 p-3">
                  <div className="mb-1 text-[10px] font-bold uppercase text-slate-400">Run Agent console</div>
                  <div className="flex gap-2">
                    <input value={runPrompt} onChange={e => setRunPrompt(e.target.value)} className={inputCls + ' w-full py-1.5 text-xs'} />
                    <button onClick={run} disabled={running} className="btn-glass-primary shrink-0 px-3 py-1.5 text-xs font-bold">{running ? 'Running…' : 'Run Agent'}</button>
                  </div>
                  {runOut && <div className="mt-2 rounded-lg bg-slate-50 p-2.5 text-[11px]"><span className="rounded-full bg-navy px-1.5 py-0.5 text-[9px] font-bold text-white">{runOut.engine === 'hub-live-engine' ? 'Live Hub Engine' : 'Mistral AI'}</span><div className="mt-1 whitespace-pre-wrap">{runOut.reply}</div></div>}
                </div>
              )}
            </div>
          )}
        </Modal>
      )}
      {uninstall && detail && <ConfirmDialog title={`Uninstall ${detail.name}?`} destructive confirmLabel="Uninstall" message="This disables the agent; its data stays."
        onCancel={() => setUninstall(false)} onConfirm={async () => { await toggle('agent', detail, false); setUninstall(false); setDetail(null); }} />}
    </div>
  );
}
