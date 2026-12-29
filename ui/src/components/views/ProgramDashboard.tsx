import { useCallback, useEffect, useRef, useState } from 'react';
import { Settings2, Image, Eye, EyeOff, ArrowUp, ArrowDown, RotateCw } from 'lucide-react';
import { api } from '../../lib/api';
import { applyPreferences } from '../../lib/preferences';
import { cn, isoWeekInfo } from '../../utils';
import { useHub } from '../../store/HubContext';
import { Card, EmptyState, ErrorState, LoadingState, inputCls } from '../ui';
import CopyChartButton from '../CopyChartButton';
import RowActionMenu from '../RowActionMenu';
import { FormField, Modal, useToast } from '../Dialog';
import UserSelect from '../UserSelect';
import HubChatBox from '../HubChatBox';

const RAG_COLORS: Record<string, string> = { on_track: '#64748B', completed: '#64748B', at_risk: '#64748B', delayed: '#64748B', green: '#64748B', amber: '#64748B', red: '#64748B' };
const WIDGETS = [
  { id: 'hub_chat', label: 'Ask The Hub Chat' },
  { id: 'kpis', label: 'KPI Strip' },
  { id: 'program_phases', label: 'Program Phases' },
  { id: 'burndown', label: 'Deliverables Burndown' },
  { id: 'projects_overview', label: 'Projects Overview' },
  { id: 'project_status', label: 'Project Status Donut' },
  { id: 'risk_summary', label: 'Risk Summary Donut' },
  { id: 'by_workstream', label: 'By Workstream' },
];

function KpiCard({ label, value, sub, onClick }: { label: string; value: React.ReactNode; sub?: string; onClick?: () => void }) {
  const content = <><div className="text-[9px] font-bold uppercase tracking-wide text-slate-500">{label}</div><div className="mt-0.5 truncate text-lg font-extrabold tabular text-navy" title={String(value)}>{value}</div>{sub && <div className="truncate text-[10px] text-slate-500">{sub}</div>}</>;
  return onClick ? <button type="button" onClick={onClick} className="rounded-2xl text-left"><Card className="h-full p-3 transition hover:border-blue-300">{content}</Card></button> : <Card className="p-3">{content}</Card>;
}

function Donut({ counts, total, svgRef, label }: { counts: Record<string, number>; total: number; svgRef: React.RefObject<SVGSVGElement>; label: string }) {
  const entries = Object.entries(counts).filter(([, value]) => value > 0);
  const radius = 40;
  const circumference = 2 * Math.PI * radius;
  let angle = -90;
  return (
    <div className="flex flex-wrap items-center gap-4">
      <svg ref={svgRef} viewBox="0 0 100 100" className="h-28 w-28 shrink-0 text-navy" role="img" aria-label={label}>
        {entries.length === 0 && <circle cx="50" cy="50" r={radius} fill="none" stroke="#CBD5E1" strokeWidth="14" />}
        {entries.map(([key, value], index) => {
          const fraction = total ? value / total : 0;
          const rotation = angle;
          angle += fraction * 360;
          return <circle key={key} cx="50" cy="50" r={radius} fill="none" stroke={RAG_COLORS[key] || '#64748B'} strokeOpacity={1 - index * 0.12} strokeWidth="14" strokeDasharray={`${fraction * circumference} ${circumference}`} transform={`rotate(${rotation} 50 50)`} />;
        })}
        <text x="50" y="54" textAnchor="middle" fontSize="16" fontWeight="bold" fill="currentColor">{total}</text>
      </svg>
      <div className="space-y-1 text-[11px]">{Object.entries(counts).map(([key, value]) => <div key={key} className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-full bg-slate-500" /><span className="capitalize">{key.replace(/_/g, ' ')}</span><b className="tabular">{value}</b></div>)}</div>
    </div>
  );
}

export default function ProgramDashboard() {
  const { dispatch, state } = useHub();
  const toast = useToast();
  const [prefs, setPrefs] = useState<any>(null);
  const [cfg, setCfg] = useState<any>(null);
  const [draft, setDraft] = useState<any | null>(null);
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filters, setFilters] = useState({ program_id: '', region: '', lead: '', phase_id: '', department: '', date_from: '', date_to: '', strict: '0' });
  const burnRef = useRef<SVGSVGElement>(null);
  const statusRef = useRef<SVGSVGElement>(null);
  const riskRef = useRef<SVGSVGElement>(null);
  const workstreamRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    api<any>('/preferences').then(result => { setPrefs(result); setCfg(result.dashboard_config || {}); }).catch(reason => setError(String(reason)));
  }, []);

  const load = useCallback(() => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => { if (value) params.set(key === 'strict' ? 'strict_governance' : key, value); });
    api<any>('/program-dashboard?' + params.toString()).then(setData).catch(reason => setError(String(reason)));
  }, [filters]);
  useEffect(() => { load(); }, [load]);

  const saveConfig = async (next: any) => {
    try {
      await api('/preferences', 'POST', { dashboard_config: next });
      const updated = await api<any>('/preferences');
      setPrefs(updated);
      setCfg(updated.dashboard_config || {});
      applyPreferences(updated);
      window.dispatchEvent(new Event('hub:preferences-changed'));
      toast.push('success', 'Dashboard preferences saved');
    } catch (reason) { toast.push('error', String(reason)); }
  };
  const openCustomize = () => { setDraft(cfg || { widgets: WIDGETS.map(widget => ({ ...widget, visible: true })) }); };
  const goto = (view: 'program' | 'projects' | 'work' | 'raid' | 'roadmap') => dispatch({ type: 'setView', view });
  const visibleWidgets = (cfg?.widgets?.length ? cfg.widgets : WIDGETS).filter((widget: any) => widget.visible !== false);
  const chatVisible = visibleWidgets.some((widget: any) => widget.id === 'hub_chat');
  const activeFilterCount = [filters.region, filters.lead, filters.phase_id, filters.department, filters.date_from, filters.date_to, filters.strict === '1' ? 'strict' : ''].filter(Boolean).length;

  if (!data) return error ? <ErrorState message={error} /> : <LoadingState label="Loading dashboard…" />;
  const kpis = data.kpis;
  const series = data.burndown.series || [];
  const maxBurndown = Math.max(...series.map((point: any) => Math.max(point.ideal_remaining, point.actual_remaining ?? 0)), 1);
  const week = isoWeekInfo();
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const status = data.meta?.calculated_status || 'ON TRACK';
  const customizeMenu = <RowActionMenu label="Customize program overview" actions={[
    { label: 'Customize Dashboard', icon: Settings2, onClick: openCustomize },
    { label: 'Next Photo', icon: RotateCw, onClick: () => saveConfig({ ...(cfg || {}), unsplash_pinned_index: (cfg?.unsplash_pinned_index || 0) + 1 }) },
    { label: cfg?.unsplash_daily_rotate === false ? 'Enable Daily Auto-Change' : 'Disable Daily Auto-Change', icon: Image, onClick: () => saveConfig({ ...(cfg || {}), unsplash_daily_rotate: cfg?.unsplash_daily_rotate === false }) },
    { label: cfg?.show_welcome_hero === false ? 'Show Welcome Banner' : 'Hide Welcome Banner', icon: cfg?.show_welcome_hero === false ? Eye : EyeOff, divider: true, onClick: () => saveConfig({ ...(cfg || {}), show_welcome_hero: cfg?.show_welcome_hero === false }) },
  ]} />;

  const renderWidget = (id: string) => {
    if (id === 'kpis') return <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
      <KpiCard label="Total Programs" value={kpis.total_programs} onClick={() => goto('program')} />
      <KpiCard label="Active Projects" value={kpis.active_projects} onClick={() => goto('projects')} />
      <KpiCard label="Completed Deliv." value={`${kpis.completed_deliverables}/${kpis.total_deliverables}`} onClick={() => goto('work')} />
      <KpiCard label="Delayed Items" value={kpis.delayed_items} />
      <KpiCard label="Progress" value={`${kpis.deliverables_progress_pct}%`} />
      <KpiCard label="Open Risks" value={kpis.open_risks} onClick={() => goto('raid')} />
      <KpiCard label="Critical Risks" value={kpis.critical_risks} onClick={() => goto('raid')} />
    </div>;
    if (id === 'program_phases') return <Card className="p-4"><div className="mb-2 flex flex-wrap items-center gap-2"><div className="text-sm font-bold text-navy">Program Phases</div><span className="flex-1" /><button type="button" onClick={() => goto('roadmap')} className="btn-glass px-3 py-1 text-[11px] font-bold">Open Multi-Year Roadmap →</button></div><div className="flex flex-wrap gap-1.5">{(data.roadmap.phases || []).map((phase: any, index: number) => <span key={phase.id} className="rounded-full border border-slate-200 bg-white/60 px-2.5 py-1 text-[10px] font-bold text-slate-700">{index + 1}. {phase.name}</span>)}</div></Card>;
    if (id === 'burndown') return <Card className="p-4"><div className="mb-2 flex items-center gap-2"><div className="text-sm font-bold text-navy">Deliverables Burndown ({data.burndown.summary.total} total)</div><span className="flex-1" /><CopyChartButton svgRef={burnRef} title="Deliverables Burndown" slug="burndown" /></div>{data.burndown.summary.total === 0 ? <EmptyState>No deliverables yet. Open the Work register to add them.</EmptyState> : <><svg ref={burnRef} viewBox="0 0 400 180" className="h-auto w-full" role="img" aria-label="Deliverables burndown chart"><line x1="20" y1="160" x2="380" y2="160" stroke="#CBD5E1" />{series.map((point: any, index: number) => { const x = 20 + (index / Math.max(series.length - 1, 1)) * 360; const idealY = 160 - (point.ideal_remaining / maxBurndown) * 140; const actualY = point.actual_remaining != null ? 160 - (point.actual_remaining / maxBurndown) * 140 : null; return <g key={point.date}>{index > 0 && <line x1={20 + ((index - 1) / Math.max(series.length - 1, 1)) * 360} y1={160 - (series[index - 1].ideal_remaining / maxBurndown) * 140} x2={x} y2={idealY} stroke="#94A3B8" strokeDasharray="4 3" strokeWidth="1.5" />}{actualY != null && index > 0 && series[index - 1].actual_remaining != null && <line x1={20 + ((index - 1) / Math.max(series.length - 1, 1)) * 360} y1={160 - (series[index - 1].actual_remaining / maxBurndown) * 140} x2={x} y2={actualY} stroke="#475569" strokeWidth="2" />}{actualY != null && <circle cx={x} cy={actualY} r="3" fill="#475569" />}</g>; })}</svg><div className="mt-1 flex flex-wrap gap-3 text-[10px] text-slate-500"><span>Total {data.burndown.summary.total}</span><span>Completed {data.burndown.summary.completed}</span><span>Remaining {data.burndown.summary.remaining}</span><span>Velocity {data.burndown.summary.velocity_per_week ?? '—'}/wk</span><span className="rounded-full bg-slate-100 px-2 py-0.5 font-bold text-slate-700">{data.burndown.summary.on_track_status}</span></div></>}</Card>;
    if (id === 'projects_overview') return <Card className="min-w-0 overflow-hidden p-0"><div className="border-b border-slate-200 px-4 py-2 text-sm font-bold text-navy">Programs & Projects Overview</div><div className="max-w-full overflow-x-auto"><table className="w-full min-w-[720px] text-xs"><thead><tr className="border-b border-slate-200 text-left text-[10px] uppercase text-slate-400">{['ID', 'Project', 'Phase', 'Lead', 'Dept', 'Progress', 'Status'].map(header => <th key={header} className="px-3 py-2">{header}</th>)}</tr></thead><tbody>{data.projects_overview.map((project: any) => <tr key={project.id} role="link" tabIndex={0} onClick={() => dispatch({ type: 'openProject', projectId: project.id })} onKeyDown={event => { if (event.key === 'Enter') dispatch({ type: 'openProject', projectId: project.id }); }} className="cursor-pointer border-b border-slate-100 hover:bg-slate-50"><td className="px-3 py-2">{project.id}</td><td className="px-3 py-2 font-semibold">{project.name}</td><td className="px-3 py-2">{project.phase_name || '—'}</td><td className="px-3 py-2">{project.lead || '—'}</td><td className="px-3 py-2">{project.department || '—'}</td><td className="px-3 py-2"><div className="flex items-center gap-2"><div className="h-1.5 w-16 rounded bg-slate-200"><div className="h-1.5 rounded bg-slate-600" style={{ width: `${project.progress_pct || 0}%` }} /></div><span>{project.progress_pct || 0}%</span></div></td><td className="px-3 py-2"><span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-700">{project.status}</span></td></tr>)}</tbody></table></div></Card>;
    if (id === 'project_status') return <Card className="p-4"><div className="mb-2 flex items-center"><div className="text-sm font-bold text-navy">Project Status Distribution</div><span className="flex-1" /><CopyChartButton svgRef={statusRef} title="Project Status" slug="status" /></div><Donut svgRef={statusRef} label="Project status distribution" counts={data.status_distribution.counts} total={data.status_distribution.total} /></Card>;
    if (id === 'risk_summary') return <Card className="p-4"><div className="mb-2 flex items-center"><div className="text-sm font-bold text-navy">Risk Summary</div><span className="flex-1" /><CopyChartButton svgRef={riskRef} title="Risk Summary" slug="risk" /></div><Donut svgRef={riskRef} label="Risk summary" counts={data.risk_summary.counts} total={data.risk_summary.total} /></Card>;
    if (id === 'by_workstream') {
      const rows = data.by_workstream || [];
      const height = Math.max(40, rows.length * 42 + 10);
      return <Card className="p-4"><div className="mb-2 flex items-center"><div className="text-sm font-bold text-navy">By Workstream</div><span className="flex-1" /><CopyChartButton svgRef={workstreamRef} title="By Workstream" slug="workstream" /></div>{rows.length === 0 ? <EmptyState>No workstream data.</EmptyState> : <svg ref={workstreamRef} viewBox={`0 0 400 ${height}`} className="h-auto w-full text-navy" role="img" aria-label="Deliverables by workstream">{rows.map((row: any, index: number) => { const y = index * 42 + 8; const width = row.deliverable_count ? (row.completed_count / row.deliverable_count) * 240 : 0; return <g key={row.name}><text x="0" y={y + 12} fontSize="11" fill="currentColor">{row.name}</text><text x="390" y={y + 12} textAnchor="end" fontSize="11" fill="currentColor">{row.completed_count}/{row.deliverable_count}</text><rect x="0" y={y + 20} width="240" height="8" rx="4" fill="#E2E8F0" /><rect x="0" y={y + 20} width={width} height="8" rx="4" fill="#64748B" /></g>; })}</svg>}</Card>;
    }
    return null;
  };

  return (
    <div className="min-w-0 space-y-4">
      {error && <ErrorState message={error} />}
      {cfg?.show_welcome_hero !== false ? <section className="relative w-full overflow-hidden rounded-[24px] text-white shadow-lg" style={{ background: prefs?.unsplash_photo ? `linear-gradient(100deg, rgba(7,17,36,0.90) 30%, rgba(7,17,36,0.30)), url(${JSON.stringify(prefs.unsplash_photo.url)}) center/cover` : 'linear-gradient(120deg,#0B2249,#475569)' }}>
        <div className="p-5 pr-14"><div className="flex flex-wrap items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-white/70">{new Date().toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short' })} · {week.label}{cfg?.unsplash_enabled !== false && <span className="rounded-full bg-white/15 px-2 py-0.5 normal-case">Daily Photo</span>}</div><div className="mt-1 text-2xl font-extrabold">{greeting}, {state.me?.name?.split(' ')[0] || state.me?.username || 'there'}</div><div className="mt-0.5 max-w-xl text-xs text-white/80">{cfg?.welcome_message || `Welcome back to The Hub — ${data.meta?.program_name || 'Program'} is ${status} · ${kpis.active_projects ?? 0} active projects · ${kpis.delayed_items ?? 0} delayed`}</div><span className="mt-2 inline-block rounded-full bg-white/90 px-2.5 py-1 text-[10px] font-bold text-slate-800">{status}</span>{prefs?.unsplash_photo?.photographer && <div className="mt-2 text-[9px] text-white/70">Photo by {prefs.unsplash_photo.photographer} · Unsplash</div>}</div><div className="absolute right-3 top-3 rounded-full bg-slate-950/30">{customizeMenu}</div>
      </section> : <div className="flex items-center gap-2"><div><h1 className="text-lg font-extrabold text-navy">Program Overview</h1><div className="text-[11px] text-slate-500">{data.meta?.program_name} · As of {data.meta?.as_of}</div></div><span className="flex-1" />{customizeMenu}</div>}
      {chatVisible && <HubChatBox programId={filters.program_id} />}
      <Card className="p-3"><div className="flex flex-wrap items-center gap-2"><button type="button" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(current => !current)} className="btn-glass flex items-center gap-1 px-3 py-1.5 text-[11px] font-bold md:hidden">Filters {activeFilterCount > 0 && <span className="rounded-full bg-navy px-1.5 text-[9px] text-white">{activeFilterCount}</span>}</button><select aria-label="Program filter" value={filters.program_id} onChange={event => setFilters({ ...filters, program_id: event.target.value })} className={cn(inputCls, 'w-auto max-w-full py-1 text-xs')}><option value="">All Programs</option>{data.meta.filter_options.programs.map((program: any) => <option key={program.id} value={program.id}>{program.name}</option>)}</select><div className={cn('flex min-w-0 flex-wrap items-center gap-2', !filtersOpen && 'hidden md:flex')}><select aria-label="Region filter" value={filters.region} onChange={event => setFilters({ ...filters, region: event.target.value })} className={cn(inputCls, 'w-auto py-1 text-xs')} disabled={!data.meta.filter_options.regions.length}><option value="">All Regions</option>{data.meta.filter_options.regions.map((region: string) => <option key={region}>{region}</option>)}</select><div className="w-44"><UserSelect ariaLabel="Lead filter" value={filters.lead} onChange={value => setFilters({ ...filters, lead: value })} /></div><select aria-label="Phase filter" value={filters.phase_id} onChange={event => setFilters({ ...filters, phase_id: event.target.value })} className={cn(inputCls, 'w-auto py-1 text-xs')}><option value="">All Phases</option>{data.meta.filter_options.phases.map((phase: any) => <option key={phase.id} value={phase.id}>{phase.name}</option>)}</select><select aria-label="Workstream filter" value={filters.department} onChange={event => setFilters({ ...filters, department: event.target.value })} className={cn(inputCls, 'w-auto py-1 text-xs')} disabled={!data.meta.filter_options.departments.length}><option value="">All Workstreams</option>{data.meta.filter_options.departments.map((department: string) => <option key={department}>{department}</option>)}</select><input aria-label="From date" type="date" value={filters.date_from} onChange={event => setFilters({ ...filters, date_from: event.target.value })} className={cn(inputCls, 'w-auto py-1 text-xs')} /><input aria-label="To date" type="date" value={filters.date_to} onChange={event => setFilters({ ...filters, date_to: event.target.value })} className={cn(inputCls, 'w-auto py-1 text-xs')} /><label className="flex items-center gap-1 text-[11px] font-semibold text-slate-600"><input type="checkbox" checked={filters.strict === '1'} onChange={event => setFilters({ ...filters, strict: event.target.checked ? '1' : '0' })} />Strict Governance</label><button type="button" onClick={() => setFilters({ program_id: '', region: '', lead: '', phase_id: '', department: '', date_from: '', date_to: '', strict: '0' })} className="rounded text-[11px] font-semibold text-blue-600 hover:underline">Reset filters</button></div></div></Card>
      {visibleWidgets.filter((widget: any) => widget.id !== 'hub_chat').map((widget: any) => <div key={widget.id} className="min-w-0">{renderWidget(widget.id)}</div>)}
      {draft && <Modal wide title="Customize Dashboard" onClose={() => setDraft(null)} footer={<><button type="button" onClick={() => setDraft(null)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">Cancel</button><button type="button" onClick={async () => { await saveConfig(draft); setDraft(null); }} className="btn-glass-primary px-3 py-1.5 text-xs font-bold">Save</button></>}><div className="space-y-3 text-xs"><label className="flex items-center gap-2 font-semibold"><input type="checkbox" checked={draft.show_welcome_hero !== false} onChange={event => setDraft({ ...draft, show_welcome_hero: event.target.checked })} />Show Welcome Hero banner</label><FormField label="Welcome message (blank = smart default)"><input value={draft.welcome_message || ''} onChange={event => setDraft({ ...draft, welcome_message: event.target.value })} className={inputCls + ' py-1.5 text-xs'} /></FormField><label className="flex items-center gap-2 font-semibold"><input type="checkbox" checked={draft.unsplash_enabled !== false} onChange={event => setDraft({ ...draft, unsplash_enabled: event.target.checked })} />Daily Unsplash photo</label><label className="flex items-center gap-2 font-semibold"><input type="checkbox" checked={draft.unsplash_daily_rotate !== false} onChange={event => setDraft({ ...draft, unsplash_daily_rotate: event.target.checked })} />Change photo automatically each day</label><FormField label="Photo collection"><select value={draft.unsplash_category || 'nordic'} onChange={event => setDraft({ ...draft, unsplash_category: event.target.value })} className={inputCls + ' py-1.5 text-xs'}>{['nordic', 'coastal', 'mountains', 'architecture', 'minimal'].map(category => <option key={category}>{category}</option>)}</select></FormField><FormField label="Custom photo URL (optional HTTPS)"><input type="url" value={draft.unsplash_custom_url || ''} onChange={event => setDraft({ ...draft, unsplash_custom_url: event.target.value })} className={inputCls + ' py-1.5 text-xs'} /></FormField><div><div className="mb-1 text-[10px] font-bold uppercase text-slate-500">Dashboard widgets (show / reorder)</div>{(draft.widgets || WIDGETS).map((widget: any, index: number, widgets: any[]) => <div key={widget.id} className="mb-1 flex items-center gap-2 rounded-lg border border-slate-100 px-2 py-1.5"><input aria-label={`Show ${widget.label || widget.id}`} type="checkbox" checked={widget.visible !== false} onChange={event => setDraft({ ...draft, widgets: widgets.map((item, itemIndex) => itemIndex === index ? { ...item, visible: event.target.checked } : item) })} /><span className="flex-1 font-semibold">{WIDGETS.find(item => item.id === widget.id)?.label || widget.id}</span><button type="button" aria-label={`Move ${widget.label || widget.id} up`} disabled={index === 0 || widget.id === 'hub_chat' || widgets[index - 1].id === 'hub_chat'} onClick={() => { const next = [...widgets]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; setDraft({ ...draft, widgets: next }); }} className="rounded p-1 hover:bg-white disabled:opacity-30"><ArrowUp size={12} /></button><button type="button" aria-label={`Move ${widget.label || widget.id} down`} disabled={index === widgets.length - 1 || widget.id === 'hub_chat' || widgets[index + 1].id === 'hub_chat'} onClick={() => { const next = [...widgets]; [next[index + 1], next[index]] = [next[index], next[index + 1]]; setDraft({ ...draft, widgets: next }); }} className="rounded p-1 hover:bg-white disabled:opacity-30"><ArrowDown size={12} /></button></div>)}</div></div></Modal>}
    </div>
  );
}
