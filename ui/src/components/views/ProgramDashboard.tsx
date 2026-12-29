import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { Card, inputCls } from '../ui';
import { cn } from '../../utils';
import { useHub } from '../../store/HubContext';
import CopyChartButton from '../CopyChartButton';
import RowActionMenu from '../RowActionMenu';
import { Modal, FormField, useToast } from '../Dialog';
import { Settings2, Image, Eye, EyeOff, ArrowUp, ArrowDown, RotateCw } from 'lucide-react';
import { useRef } from 'react';

const RAG_COLORS: Record<string, string> = { on_track: '#10B981', completed: '#0EA5E9', at_risk: '#F59E0B', delayed: '#EF4444' };

function KpiCard({ label, value, sub, color, onClick, showDot }: { label: string; value: any; sub?: string; color: string; onClick?: () => void; showDot?: boolean }) {
  return (
    <Card onClick={onClick} className={cn('p-3', onClick && 'cursor-pointer hover:border-blue-300')}>
      <div className="flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-wide text-slate-400">{showDot && <span className="inline-block h-2 w-2 rounded-full" style={{ background: color }} />}{label}</div>
      <div className="mt-0.5 truncate text-lg font-extrabold tabular text-navy" title={String(value)}>{value}</div>
      {sub && <div className="truncate text-[10px] text-slate-400">{sub}</div>}
    </Card>
  );
}

function Donut({ counts, total, colors, svgRef }: { counts: Record<string, number>; total: number; colors: Record<string, string>; svgRef?: React.RefObject<SVGSVGElement> }) {
  const entries = Object.entries(counts).filter(([, v]) => v > 0);
  const r = 40, c = 2 * Math.PI * r;
  let a = -90;
  return (
    <div className="flex items-center gap-4">
      <svg ref={svgRef} viewBox="0 0 100 100" className="h-28 w-28 shrink-0">
        {entries.length === 0 && <circle cx="50" cy="50" r={r} fill="none" stroke="#e5e7eb" strokeWidth="14" />}
        {entries.map(([k, v]) => {
          const frac = total ? v / total : 0; const a2 = a + frac * 360;
          const el = <circle key={k} cx="50" cy="50" r={r} fill="none" stroke={colors[k]} strokeWidth="14" strokeDasharray={`${frac * c} ${c}`} transform={`rotate(${a} 50 50)`} />;
          a = a2; return el;
        })}
        <text x="50" y="54" textAnchor="middle" fontSize="16" fontWeight="bold" fill="#0f2a4a">{total}</text>
      </svg>
      <div className="space-y-1 text-[11px]">{Object.entries(counts).map(([k, v]) => (
        <div key={k} className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: colors[k] }} /><span className="capitalize">{k.replace('_', ' ')}</span><b className="tabular">{v}</b></div>
      ))}</div>
    </div>
  );
}

const WIDGETS = [
  { id: 'kpis', label: 'KPI Strip' }, { id: 'program_phases', label: 'Program Phases' }, { id: 'burndown', label: 'Deliverables Burndown' },
  { id: 'projects_overview', label: 'Projects Overview' }, { id: 'project_status', label: 'Project Status Donut' }, { id: 'risk_summary', label: 'Risk Summary Donut' }, { id: 'by_workstream', label: 'By Workstream' },
];

export default function ProgramDashboard() {
  const { dispatch, state } = useHub();
  const toast = useToast();
  const [prefs, setPrefs] = useState<any>(null);
  const [cfg, setCfg] = useState<any>(null);
  const [customize, setCustomize] = useState(false);
  useEffect(() => { api<any>('/preferences').then(x => { setPrefs(x); setCfg(x.dashboard_config || {}); }).catch(() => {}); }, []);
  const vis = (id: string) => { const w = (cfg?.widgets || []).find((x: any) => x.id === id); return !w || w.visible !== false; };
  const [d, setD] = useState<any>(null);
  const [f, setF] = useState({ program_id: '', region: '', lead: '', phase_id: '', department: '', date_from: '', date_to: '', strict: '0' });
  const [view, setView] = useState<'flow' | 'geo'>('flow');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const activeFilterCount = [f.region, f.lead, f.phase_id, f.department, f.date_from, f.date_to, f.strict === '1' ? 'strict' : ''].filter(Boolean).length;
  const refRoadmap = useRef<SVGSVGElement>(null);
  const refBurn = useRef<SVGSVGElement>(null);
  const refStatus = useRef<SVGSVGElement>(null);
  const refRisk = useRef<SVGSVGElement>(null);
  const refWs = useRef<SVGSVGElement>(null);
  const refHours = useRef<SVGSVGElement>(null);
  const load = () => {
    const p = new URLSearchParams();
    Object.entries(f).forEach(([k, v]) => { if (v) p.set(k === 'strict' ? 'strict_governance' : k, v); });
    api<any>('/program-dashboard?' + p.toString()).then(setD).catch(() => {});
  };
  useEffect(load, [JSON.stringify(f)]);
  useEffect(() => { if (d) setView(d.meta.has_geo_data ? 'geo' : 'flow'); }, [d?.meta?.has_geo_data]);
  const k = d?.kpis;
  const goto = (v: string) => dispatch({ type: 'setView', view: v as any });
  if (!d) return <div className="text-sm text-slate-400">Loading dashboard…</div>;
  const phases = d.roadmap.phases || [];
  const series = d.burndown.series || [];
  const maxB = Math.max(...series.map((s: any) => Math.max(s.ideal_remaining, s.actual_remaining ?? 0)), 1);
  return (
    <div className="space-y-4">
      {(!cfg || cfg.show_welcome_hero !== false) && (
        <div className="relative overflow-hidden rounded-[24px] text-white shadow-lg" style={{ background: prefs?.unsplash_photo ? `linear-gradient(100deg, rgba(7,17,36,0.88) 30%, rgba(7,17,36,0.25)), url(${prefs.unsplash_photo.url}) center/cover` : 'linear-gradient(120deg,#0B2249,#2563EB)' }}>
          <div className="p-5">
            <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-white/70">
              {new Date().toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short' })} · W{(() => { const t = new Date(); const d0 = new Date(Date.UTC(t.getFullYear(), 0, 4)); return Math.ceil((((t.getTime() - d0.getTime()) / 86400000) + d0.getUTCDay() + 1) / 7); })()}
              {cfg?.unsplash_enabled !== false && <span className="rounded-full bg-white/15 px-2 py-0.5 normal-case">· Daily Photo</span>}
            </div>
            <div className="mt-1 text-2xl font-extrabold">{(() => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; })()}, {(state.me?.name || '').split(' ')[0] || 'there'}</div>
            <div className="mt-0.5 max-w-xl text-xs text-white/80">{cfg?.welcome_message || `Welcome back to The Hub — ${d?.meta?.program_name || 'Program'} is ${d?.meta?.calculated_status || 'ON TRACK'} · ${d?.kpis?.active_projects ?? 0} active projects · ${d?.kpis?.delayed_items ?? 0} delayed`}</div>
            <span className={cn('mt-2 inline-block rounded-full px-2.5 py-1 text-[10px] font-bold', d?.meta?.calculated_status === 'ON TRACK' ? 'bg-emerald-400/90 text-emerald-950' : 'bg-rose-400/90 text-rose-950')}>{d?.meta?.calculated_status || 'ON TRACK'}</span>
            {prefs?.unsplash_photo?.photographer && <div className="mt-2 text-[9px] text-white/50">Photo by {prefs.unsplash_photo.photographer} · Unsplash</div>}
          </div>
          <div className="absolute right-3 top-3">
            <RowActionMenu actions={[
              { label: 'Customize Dashboard', icon: Settings2, onClick: () => setCustomize(true) },
              { label: 'Next Photo', icon: RotateCw, onClick: () => { const n = { ...(cfg || {}), unsplash_pinned_index: ((cfg?.unsplash_pinned_index || 0) + 1) }; api('/preferences', 'POST', { dashboard_config: n }).then(() => api<any>('/preferences')).then(x => { setPrefs(x); setCfg(x.dashboard_config); }); } },
              { label: cfg?.unsplash_daily_rotate === false ? 'Enable Daily Auto-Change' : 'Disable Daily Auto-Change', active: cfg?.unsplash_daily_rotate !== false, icon: Image, onClick: () => { const n = { ...(cfg || {}), unsplash_daily_rotate: cfg?.unsplash_daily_rotate === false }; api('/preferences', 'POST', { dashboard_config: n }).then(() => api<any>('/preferences')).then(x => { setPrefs(x); setCfg(x.dashboard_config); toast.push('success', 'Saved'); }); } },
              { divider: true, label: '', onClick: () => {} },
              { label: 'Hide Welcome Banner', icon: EyeOff, onClick: () => { const n = { ...(cfg || {}), show_welcome_hero: false }; api('/preferences', 'POST', { dashboard_config: n }).then(() => setCfg(n)); } },
            ]} />
          </div>
        </div>
      )}
      {cfg && cfg.show_welcome_hero === false && (
        <div className="flex items-center gap-2">
          <h1 className="text-lg font-extrabold text-navy">Program Overview</h1>
          <span className="text-[11px] text-slate-500">{d?.meta?.program_name} · As of {d?.meta?.as_of}</span>
          <span className="flex-1" />
          <RowActionMenu actions={[{ label: 'Customize Dashboard', icon: Settings2, onClick: () => setCustomize(true) }, { label: 'Show Welcome Banner', icon: Eye, onClick: () => { const n = { ...(cfg || {}), show_welcome_hero: true }; api('/preferences', 'POST', { dashboard_config: n }).then(() => setCfg(n)); } }]} />
        </div>
      )}
      {/* filters */}
      <Card className="p-3">
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => setFiltersOpen(!filtersOpen)} className="btn-glass flex items-center gap-1 px-3 py-1.5 text-[11px] font-bold md:hidden">Filters {activeFilterCount > 0 && <span className="rounded-full bg-navy px-1.5 text-[9px] text-white">{activeFilterCount}</span>}</button>
          <select value={f.program_id} onChange={e => setF({ ...f, program_id: e.target.value })} className={cn(inputCls, 'w-auto py-1 text-xs')}><option value="">All Programs</option>{d.meta.filter_options.programs.map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          <div className={cn("flex flex-wrap items-center gap-2", !filtersOpen && "hidden md:flex")}>
          <select value={f.region} onChange={e => setF({ ...f, region: e.target.value })} className={cn(inputCls, 'w-auto py-1 text-xs')} disabled={!d.meta.filter_options.regions.length}><option value="">All Regions</option>{d.meta.filter_options.regions.map((r: string) => <option key={r}>{r}</option>)}</select>
          <select value={f.lead} onChange={e => setF({ ...f, lead: e.target.value })} className={cn(inputCls, 'w-auto py-1 text-xs')}><option value="">All Leads</option>{d.meta.filter_options.leads.map((r: string) => <option key={r}>{r}</option>)}</select>
          <select value={f.phase_id} onChange={e => setF({ ...f, phase_id: e.target.value })} className={cn(inputCls, 'w-auto py-1 text-xs')}><option value="">All Phases</option>{d.meta.filter_options.phases.map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          <select value={f.department} onChange={e => setF({ ...f, department: e.target.value })} className={cn(inputCls, 'w-auto py-1 text-xs')} disabled={!d.meta.filter_options.departments.length}><option value="">All Workstreams</option>{d.meta.filter_options.departments.map((r: string) => <option key={r}>{r}</option>)}</select>
          <input type="date" value={f.date_from} onChange={e => setF({ ...f, date_from: e.target.value })} className={cn(inputCls, 'w-auto py-1 text-xs')} />
          <input type="date" value={f.date_to} onChange={e => setF({ ...f, date_to: e.target.value })} className={cn(inputCls, 'w-auto py-1 text-xs')} />
          <label className="flex items-center gap-1 text-[11px] font-semibold text-slate-600"><input type="checkbox" checked={f.strict === '1'} onChange={e => setF({ ...f, strict: e.target.checked ? '1' : '0' })} /> Strict Governance</label>
          <button onClick={() => setF({ program_id: '', region: '', lead: '', phase_id: '', department: '', date_from: '', date_to: '', strict: '0' })} className="text-[11px] font-semibold text-blue-600 hover:underline">Reset filters</button>
          </div>
        </div>
      </Card>
      {vis('kpis') && <>
      {/* KPI rows */}
      <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
        <KpiCard label="Total Programs" value={k.total_programs} color="#3B82F6" onClick={() => goto('program')} />
        <KpiCard label="Active Projects" value={k.active_projects} color="#10B981" onClick={() => goto('projects')} />
        <KpiCard label="Completed Deliv." value={`${k.completed_deliverables}/${k.total_deliverables}`} color="#6366F1" onClick={() => goto('work')} />
        <KpiCard label="Delayed Items" value={k.delayed_items} color="#F59E0B" showDot={k.delayed_items > 0} />
        
        
        
      </div>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
        <KpiCard label="Progress" value={k.deliverables_progress_pct + '%'} color="#3B82F6" />
        
        <KpiCard label="Open Risks" value={k.open_risks} color="#F59E0B" onClick={() => goto('raid')} />
        <KpiCard label="Critical Risks" value={k.critical_risks} color="#EF4444" showDot={k.critical_risks > 0} onClick={() => goto('risks')} />
        <KpiCard label="Planned Hours" value={k.planned_hours + 'h'} color="#64748B" onClick={() => goto('time')} />
        <KpiCard label="Actual Hours" value={k.actual_hours + 'h'} color="#64748B" onClick={() => goto('time')} />
        <KpiCard label="Hours Variance" value={(k.hours_variance > 0 ? '+' : '') + k.hours_variance + 'h'} color={k.hours_variance > 0 ? '#EF4444' : '#10B981'} sub="+ = over plan" />
      </div>
      </>}
      {vis('program_phases') && vis('burndown') && <>
      {/* upper row */}
      <div className="grid gap-4 lg:grid-cols-[55%_45%]">
        <Card className="p-4">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <div className="text-sm font-bold text-navy">Schedule Progress & Deployment Map</div>
            <span className="flex-1" /><CopyChartButton svgRef={refRoadmap} title="Schedule Progress" slug="roadmap" />
            <span className="flex-1" />
            <div className="flex rounded-lg border border-slate-200 text-[10px] font-semibold">
              <button onClick={() => setView('flow')} className={cn('px-2 py-1 rounded-l-lg', view === 'flow' && 'bg-navy text-white')}>Roadmap Flow</button>
              <button onClick={() => setView('geo')} className={cn('px-2 py-1 rounded-r-lg', view === 'geo' && 'bg-navy text-white')}>Geo Map</button>
            </div>
          </div>
          {view === 'flow' ? (
            <div>
              <svg ref={refRoadmap} viewBox={`0 0 ${Math.max(phases.length * 150, 300)} 120`} className="w-full overflow-visible">
                {phases.map((ph: any, i: number) => {
                  const x = 10 + i * 150;
                  return (
                    <g key={ph.id}>
                      <rect x={x} y={30} width={130} height={46} rx={8} fill="#fff" stroke="#0a6ed1" strokeWidth={i === 0 ? 2 : 1} onClick={() => setF({ ...f, phase_id: f.phase_id === ph.id ? '' : ph.id })} className="cursor-pointer" />
                      <text x={x + 65} y={50} textAnchor="middle" fontSize="10" fontWeight="bold" fill="#0f2a4a">{ph.name}</text>
                      <text x={x + 65} y={66} textAnchor="middle" fontSize="8" fill="#6b7280">{ph.start_date || ''} → {ph.end_date || ''}</text>
                      {i < phases.length - 1 && <line x1={x + 130} y1={53} x2={x + 150} y2={53} stroke="#94a3b8" strokeWidth="2" markerEnd="url(#arr)" />}
                    </g>
                  );
                })}
                <defs><marker id="arr" markerWidth="6" markerHeight="6" refX="6" orient="auto"><path d="M0,0 L6,3 L0,6 z" fill="#94a3b8" /></marker></defs>
              </svg>
            </div>
          ) : d.meta.has_geo_data ? (
            <svg viewBox="0 0 400 260" className="w-full">
              <rect x="60" y="20" width="300" height="220" rx="10" fill="#eef4fb" stroke="#cbd5e1" />
              <text x="210" y="130" textAnchor="middle" fontSize="10" fill="#94a3b8">Europe (auto-fit)</text>
              {d.roadmap.sites.filter((s: any) => s.lat != null).map((s: any, i: number) => {
                const x = 90 + ((s.lng + 30) / 60) * 240, y = 40 + ((70 - s.lat) / 40) * 180;
                return <g key={i}><circle cx={x} cy={y} r={7} fill={RAG_COLORS[s.status] || '#0a6ed1'} stroke="#fff" strokeWidth="2" /><text x={x} y={y - 10} textAnchor="middle" fontSize="8" fill="#0f2a4a">{s.site_name}</text></g>;
              })}
            </svg>
          ) : (
            <div className="rounded-lg bg-slate-50 p-4 text-center text-xs text-slate-500">No geo data yet — add Region / Site / coordinates on a project in <button className="font-bold text-blue-600 underline" onClick={() => goto('projects')}>Projects</button>.</div>
          )}
          <div className="mt-2 flex flex-wrap gap-3 text-[10px] text-slate-500">
            {Object.entries(RAG_COLORS).map(([k, c]) => <span key={k} className="flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: c }} />{k.replace('_', ' ')}</span>)}
          </div>
        </Card>
        <Card className="p-4">
          <div className="mb-2 flex items-center"><div className="text-sm font-bold text-navy">Deliverables Burndown ({d.burndown.summary.total} total)</div><span className="flex-1" /><CopyChartButton svgRef={refBurn} title="Deliverables Burndown" slug="burndown" /></div>
          {d.burndown.summary.total === 0 ? (
            <div className="rounded-lg bg-slate-50 p-4 text-center text-xs text-slate-500">No deliverables yet — open <button className="font-bold text-blue-600 underline" onClick={() => goto('work')}>Work register</button>.</div>
          ) : (
            <>
              <svg ref={refBurn} viewBox="0 0 400 180" className="w-full">
                {series.map((s: any, i: number) => {
                  const x = 20 + (i / Math.max(series.length - 1, 1)) * 360, yI = 160 - (s.ideal_remaining / maxB) * 140, yA = s.actual_remaining != null ? 160 - (s.actual_remaining / maxB) * 140 : null;
                  return <g key={s.date}>
                    {i > 0 && <line x1={20 + ((i - 1) / Math.max(series.length - 1, 1)) * 360} y1={160 - (series[i - 1].ideal_remaining / maxB) * 140} x2={x} y2={yI} stroke="#94a3b8" strokeDasharray="4 3" strokeWidth="1.5" />}
                    {yA != null && i > 0 && series[i - 1].actual_remaining != null && <line x1={20 + ((i - 1) / Math.max(series.length - 1, 1)) * 360} y1={160 - (series[i - 1].actual_remaining / maxB) * 140} x2={x} y2={yA} stroke="#0a6ed1" strokeWidth="2" />}
                    {yA != null && <circle cx={x} cy={yA} r="3" fill="#0a6ed1" />}
                  </g>;
                })}
                <line x1="20" y1="160" x2="380" y2="160" stroke="#cbd5e1" />
              </svg>
              <div className="mt-1 flex flex-wrap gap-3 text-[10px] text-slate-500">
                <span>Total {d.burndown.summary.total}</span><span>Completed {d.burndown.summary.completed}</span><span>Remaining {d.burndown.summary.remaining}</span>
                <span>Velocity {d.burndown.summary.velocity_per_week ?? '—'}/wk</span>
                <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold', d.burndown.summary.on_track_status === 'ON TRACK' ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700')}>{d.burndown.summary.on_track_status}</span>
              </div>
            </>
          )}
        </Card>
      </div>
      </>}
      {vis('projects_overview') && vis('project_status') && vis('risk_summary') && <>
      {/* middle row */}
      <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-[50%_25%_25%]">
        <Card className="overflow-x-auto -mx-2 px-2 p-0">
          <div className="border-b border-slate-200 px-4 py-2 text-sm font-bold text-navy">Programs & Projects Overview</div>
          <table className="w-full min-w-[720px] text-xs">
            <thead><tr className="border-b border-slate-200 text-left text-[10px] uppercase text-slate-400">{['ID', 'Project', 'Phase', 'Lead', 'Dept', 'Progress', 'Status'].map(h => <th key={h} className="px-3 py-2">{h}</th>)}</tr></thead>
            <tbody>{d.projects_overview.map((p: any) => (
              <tr key={p.id} onClick={() => dispatch({ type: 'openProject', projectId: p.id })} className="cursor-pointer border-b border-slate-100 hover:bg-slate-50">
                <td className="px-3 py-2">{p.id}</td><td className="px-3 py-2 font-semibold">{p.name}</td><td className="px-3 py-2">{p.phase_name || '—'}</td><td className="px-3 py-2">{p.lead || '—'}</td><td className="px-3 py-2">{p.department || '—'}</td>
                <td className="px-3 py-2"><span className="rounded-full px-2 py-0.5 text-[10px] font-bold text-white" style={{ background: RAG_COLORS[p.status] || '#64748B' }}>{p.status}</span></td>
                <td className="px-3 py-2"><div className="h-1.5 w-16 rounded bg-slate-200"><div className="h-1.5 rounded bg-blue-500" style={{ width: (p.progress_pct || 0) + '%' }} /></div></td>
              </tr>
            ))}</tbody>
          </table>
        </Card>
        <Card className="p-4"><div className="mb-2 flex items-center"><div className="text-sm font-bold text-navy">Project Status Distribution</div><span className="flex-1" /><CopyChartButton svgRef={refStatus} title="Project Status" slug="status" /></div>
          <Donut svgRef={refStatus} counts={d.status_distribution.counts} total={d.status_distribution.total} colors={RAG_COLORS} /></Card>
        <Card className="p-4"><div className="mb-2 flex items-center"><div className="text-sm font-bold text-navy">Risk Summary</div><span className="flex-1" /><CopyChartButton svgRef={refRisk} title="Risk Summary" slug="risk" /></div>
          <Donut svgRef={refRisk} counts={d.risk_summary.counts} total={d.risk_summary.total} colors={{ critical: '#EF4444', high: '#F97316', medium: '#F59E0B', low: '#10B981' }} /></Card>
      </div>
      </>}
      {vis('by_workstream') && <>
      {/* bottom row */}
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="p-4">
          <div className="mb-2 flex items-center"><div className="text-sm font-bold text-navy">By Workstream</div><span className="flex-1" /><CopyChartButton svgRef={refWs} title="By Workstream" slug="workstream" /></div>
          <svg ref={refWs} viewBox="0 0 300 20" className="hidden" /><div className="space-y-1.5">{d.by_workstream.map((w: any) => (
            <div key={w.name}>
              <div className="flex justify-between text-[11px]"><span className="truncate">{w.name}</span><span className="tabular text-slate-500">{w.completed_count}/{w.deliverable_count}</span></div>
              <div className="h-2 rounded bg-slate-100"><div className="h-2 rounded bg-blue-500" style={{ width: (w.deliverable_count ? w.completed_count / w.deliverable_count * 100 : 0) + '%' }} /></div>
            </div>
          ))}</div>
        </Card>
        <Card className="p-4">
          <div className="mb-2 flex items-center"><div className="text-sm font-bold text-navy">Planned vs Actual Hours</div><span className="flex-1" /><CopyChartButton svgRef={refHours} title="Planned vs Actual Hours" slug="hours" /></div>
          <svg ref={refHours} viewBox="0 0 300 120" className="w-full">
            {(() => { const m = Math.max(...d.hours_trend.map((h: any) => h.actual_hours), 1); return d.hours_trend.map((h: any, i: number) => {
              const x = 15 + (i / Math.max(d.hours_trend.length - 1, 1)) * 270, y = 105 - (h.actual_hours / m) * 90;
              return <g key={h.period_key}>{i > 0 && <line x1={15 + ((i - 1) / Math.max(d.hours_trend.length - 1, 1)) * 270} y1={105 - (d.hours_trend[i - 1].actual_hours / m) * 90} x2={x} y2={y} stroke="#0a6ed1" strokeWidth="2" />}<circle cx={x} cy={y} r="2.5" fill="#0a6ed1" /><text x={x} y={116} textAnchor="middle" fontSize="9" fill="#64748B">{new Date(h.period_key + "-02T12:00").toLocaleDateString("en-GB", { month: "short" })}</text></g>;
            }); })()}
          </svg>
        </Card>
              </div>
      </>}
      {customize && cfg && (
        <Modal wide title="Customize Dashboard" onClose={() => setCustomize(false)} footer={<>
          <button onClick={() => setCustomize(false)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">Cancel</button>
          <button onClick={async () => { await api('/preferences', 'POST', { dashboard_config: cfg }); setCustomize(false); toast.push('success', 'Dashboard saved ✓'); }} className="btn-glass-primary px-3 py-1.5 text-xs font-bold">Save</button>
        </>}>
          <div className="space-y-3 text-xs">
            <label className="flex items-center gap-2 font-semibold"><input type="checkbox" checked={cfg.show_welcome_hero !== false} onChange={e => setCfg({ ...cfg, show_welcome_hero: e.target.checked })} /> Show Welcome Hero banner</label>
            <FormField label="Welcome message (blank = smart default)"><input value={cfg.welcome_message || ''} onChange={e => setCfg({ ...cfg, welcome_message: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'} /></FormField>
            <label className="flex items-center gap-2 font-semibold"><input type="checkbox" checked={cfg.unsplash_enabled !== false} onChange={e => setCfg({ ...cfg, unsplash_enabled: e.target.checked })} /> Daily Unsplash photo</label>
            <label className="flex items-center gap-2 font-semibold"><input type="checkbox" checked={cfg.unsplash_daily_rotate !== false} onChange={e => setCfg({ ...cfg, unsplash_daily_rotate: e.target.checked })} /> Change photo automatically each day</label>
            <FormField label="Photo collection"><select value={cfg.unsplash_category || 'nordic'} onChange={e => setCfg({ ...cfg, unsplash_category: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'}>{['nordic', 'coastal', 'mountains', 'architecture', 'minimal'].map(c => <option key={c}>{c}</option>)}</select></FormField>
            <FormField label="Custom photo URL (optional https)"><input value={cfg.unsplash_custom_url || ''} onChange={e => setCfg({ ...cfg, unsplash_custom_url: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'} /></FormField>
            <div>
              <div className="mb-1 text-[10px] font-bold uppercase text-slate-400">Dashboard widgets (show / reorder)</div>
              {(cfg.widgets || WIDGETS).map((w: any, i: number) => (
                <div key={w.id} className="mb-1 flex items-center gap-2 rounded-lg border border-slate-100 px-2 py-1.5">
                  <input type="checkbox" checked={w.visible !== false} onChange={e => { const ws = (cfg.widgets || WIDGETS).map((x: any, j: number) => j === i ? { ...x, visible: e.target.checked } : x); setCfg({ ...cfg, widgets: ws }); }} />
                  <span className="flex-1 font-semibold">{(WIDGETS.find(x => x.id === w.id)?.label) || w.id}</span>
                  <button onClick={() => { const ws = [...(cfg.widgets || WIDGETS)]; const [x] = ws.splice(i, 1); ws.splice(Math.max(0, i - 1), 0, x); setCfg({ ...cfg, widgets: ws }); }} className="rounded p-1 hover:bg-white"><ArrowUp size={12} /></button>
                  <button onClick={() => { const ws = [...(cfg.widgets || WIDGETS)]; const [x] = ws.splice(i, 1); ws.splice(Math.min(ws.length, i + 1), 0, x); setCfg({ ...cfg, widgets: ws }); }} className="rounded p-1 hover:bg-white"><ArrowDown size={12} /></button>
                </div>
              ))}
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
