import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { Modal, FormField, useToast } from '../Dialog';
import { Card, EmptyState, ErrorState, LoadingState, inputCls } from '../ui';
import { cn } from '../../utils';
import UserSelect from '../UserSelect';
import RowActionMenu from '../RowActionMenu';

const TYPE_PILL: Record<string, string> = { internal: 'bg-blue-100 text-blue-700', system_integrator: 'bg-violet-100 text-violet-700', vendor: 'bg-amber-100 text-amber-800', contractor: 'bg-teal-100 text-teal-700' };
const initials = (n: string) => (n || '?').split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
const utilColor = (p: number | null) => p == null ? 'text-slate-400' : p > 100 ? 'text-rose-600' : p >= 70 ? 'text-emerald-600' : 'text-blue-600';

function Kpi({ label, value, sub, onClick }: { label: string; value: any; sub?: string; onClick?: () => void }) {
  const content = <><div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{label}</div><div className="text-xl font-extrabold tabular text-navy">{value}</div>{sub && <div className="text-[10px] text-slate-500">{sub}</div>}</>;
  return onClick ? <button type="button" onClick={onClick} className="rounded-2xl text-left"><Card className="h-full p-3 hover:border-blue-300">{content}</Card></button> : <Card className="p-3">{content}</Card>;
}

function OverviewTab({ onJump }: { onJump: (tab: string) => void }) {
  const [ov, setOv] = useState<any>(null);
  const [error, setError] = useState('');
  useEffect(() => { api<any>('/resources/overview').then(setOv).catch(reason => setError(String(reason))); }, []);
  if (!ov) return error ? <ErrorState message={error} /> : <LoadingState />;
  const k = ov.kpis;
  const maxV = Math.max(...ov.capacity_trend.map((b: any) => Math.max(b.net_capacity, b.hard_planned + b.soft_planned, b.actual_hours)), 1);
  const dist = ov.type_distribution;
  const distTotal = Object.values(dist).reduce((a: number, b: any) => a + b, 0) || 1;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Active resources" value={k.total_active} sub={`${k.internal_count} internal · ${k.external_count} external`} />
        <Kpi label="Avg utilization" value={k.avg_utilization_pct + '%'} />
        <Kpi label="Over-allocated" value={k.over_allocated_count} sub="> 100%" onClick={() => onJump('capacity')} />
        <Kpi label="Bench hours" value={k.bench_hours + 'h'} sub={`${k.bench_count} people ≤ 80%`} />
        <Kpi label="Conflicts" value={ov.conflicts.length} sub="peak overloads" onClick={() => onJump('capacity')} />
        <Kpi label="Generic owners" value={k.generic_owner_items} sub="need a named owner" onClick={() => onJump('actuals')} />
      </div>
      <Card className="p-4">
        <div className="mb-2 text-sm font-bold text-navy">Capacity vs planned vs actual</div>
        <svg viewBox="0 0 720 180" className="w-full" role="img" aria-label="Resource capacity, planned allocation, and actual hours trend">
          {ov.capacity_trend.map((b: any, i: number) => {
            const x = 10 + i * 44, w = 30;
            const hH = (b.hard_planned / maxV) * 140, hS = (b.soft_planned / maxV) * 140, hA = (b.actual_hours / maxV) * 140, hN = (b.net_capacity / maxV) * 140;
            return (
              <g key={b.bucket_key}>
                <rect x={x} y={160 - hN} width={w} height={hN} fill="#e5e7eb" />
                <rect x={x} y={160 - hH} width={w} height={hH} fill="#1e40af" />
                <rect x={x} y={160 - hH - hS} width={w} height={hS} fill="#93c5fd" />
                <rect x={x} y={160 - hA} width={w} height={Math.max(hA, 1)} fill="#f59e0b" />
                <text x={x + w / 2} y={174} fontSize="8" textAnchor="middle" fill="#6b7280">{b.bucket_key.slice(5)}</text>
              </g>
            );
          })}
          <line x1="0" y1="160" x2="720" y2="160" stroke="#9ca3af" />
        </svg>
        <div className="mt-1 flex gap-4 text-[10px] text-slate-500"><span>■ net capacity</span><span>■ hard</span><span>■ soft</span><span>■ actual</span></div>
      </Card>
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="p-4">
          <div className="mb-2 text-sm font-bold text-navy">Resource types</div>
          <svg viewBox="0 0 120 120" className="mx-auto h-28" role="img" aria-label="Resource type distribution">
            {(() => { let a = -90; return Object.entries(dist).map(([t, v]: any) => { const frac = v / distTotal; const a2 = a + frac * 360; const r = 40, c = 2 * Math.PI * r; const el = <circle key={t} cx="60" cy="60" r={r} fill="none" strokeWidth="16" stroke={['#1e40af','#8b5cf6','#f59e0b','#14b8a6'][Object.keys(dist).indexOf(t)]} strokeDasharray={`${frac * c} ${c}`} transform={`rotate(${a} 60 60)`} />; a = a2; return el; }); })()}
          </svg>
          <div className="mt-1 space-y-0.5 text-[11px]">{Object.entries(dist).map(([t, v]: any) => <div key={t} className="flex justify-between"><span className="capitalize">{t.replace('_', ' ')}</span><span className="tabular font-bold">{v}</span></div>)}</div>
        </Card>
        <Card className="p-4">
          <div className="mb-2 text-sm font-bold text-navy">Conflicts & bench</div>
          {ov.conflicts.length === 0 && <EmptyState>No over-allocations.</EmptyState>}
          {ov.conflicts.map((c: any) => (
            <div key={c.resource_id} className="mb-1 flex items-center gap-2 border-b border-slate-100 pb-1 text-xs">
              <span className="font-semibold">{c.name}</span>
              <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">{c.peak_pct}% @ {c.peak_bucket}</span>
              <span className="flex-1" />
              <button type="button" onClick={() => onJump('capacity')} className="rounded border border-slate-200 px-1.5 py-0.5 text-[10px] font-semibold">Rebalance →</button>
            </div>
          ))}
        </Card>
      </div>
    </div>
  );
}

function DirectoryTab({ onOpen }: { onOpen: (id: string) => void }) {
  const [data, setData] = useState<any>(null);
  const [q, setQ] = useState('');
  const [fType, setFType] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(() => api<any>('/resources?q=' + encodeURIComponent(q) + (fType ? '&resource_type=' + fType : '')).then(setData).catch(reason => setError(String(reason))), [q, fType]);
  useEffect(() => { load(); }, [load]);
  const res = data?.resources || [];
  if (!data && !error) return <LoadingState />;
  return (
    <div>
      {error && <div className="mb-2"><ErrorState message={error} /></div>}
      <div className="mb-3 flex flex-wrap gap-2">
        <input aria-label="Search resources" value={q} onChange={e => setQ(e.target.value)} placeholder="Search name, role, vendor…" className={cn(inputCls, 'w-full py-1.5 text-xs sm:w-64')} />
        <select aria-label="Resource type filter" value={fType} onChange={e => setFType(e.target.value)} className={cn(inputCls, 'w-auto py-1.5 text-xs')}>
          <option value="">All types</option><option value="internal">Internal</option><option value="system_integrator">SI</option><option value="vendor">Vendor</option><option value="contractor">Contractor</option>
        </select>
      </div>
      <Card className="hidden overflow-x-auto p-0 md:block">
        <table className="w-full min-w-[860px] text-xs">
          <thead><tr className="border-b border-slate-200 text-left text-[10px] uppercase text-slate-400">{['Resource', 'Type', 'Role / Dept', 'Skills', 'Capacity', 'Utilization', 'Status', ''].map(h => <th key={h} className="px-3 py-2">{h}</th>)}</tr></thead>
          <tbody>{res.map((r: any) => (
            <tr key={r.id} role="link" tabIndex={0} aria-label={`Open ${r.full_name} details`} onClick={() => onOpen(r.id)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onOpen(r.id); } }} className="cursor-pointer border-b border-slate-100 outline-none hover:bg-slate-50 focus-visible:bg-blue-50">
              <td className="px-3 py-2"><div className="flex items-center gap-2"><span className="flex h-7 w-7 items-center justify-center rounded-full text-[10px] font-bold text-white" style={{ background: r.avatar_color || '#1e40af' }}>{initials(r.full_name)}</span><div><div className="font-bold">{r.full_name}</div>{r.username && <div className="text-[10px] text-slate-400">@{r.username}</div>}</div></div></td>
              <td className="px-3 py-2"><span className={cn('rounded-full px-2 py-0.5 text-[10px] font-semibold', TYPE_PILL[r.resource_type])}>{r.resource_type.replace('_', ' ')}</span>{r.vendor_org && <div className="text-[10px] text-slate-400">{r.vendor_org}</div>}</td>
              <td className="px-3 py-2">{r.role_title || '—'}<div className="text-[10px] text-slate-400">{r.department} {r.region ? '· ' + r.region : ''}</div></td>
              <td className="px-3 py-2">{r.skills.slice(0, 3).map((s: any) => <span key={s.skill_name} className="mr-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10px]">{s.skill_name}{'★'.repeat(s.proficiency)}</span>)}{r.skills.length > 3 && <span className="text-[10px] text-slate-400">+{r.skills.length - 3}</span>}</td>
              <td className="px-3 py-2 tabular">{r.weekly_capacity_hours}h/wk</td>
              <td className={cn('px-3 py-2 font-bold tabular', utilColor(r.active_allocation_pct))}>{r.active_allocation_pct == null ? '—' : r.active_allocation_pct + '%'}</td>
              <td className="px-3 py-2"><span className={cn('rounded-full px-2 py-0.5 text-[10px] font-semibold', r.status === 'active' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500')}>{r.status}</span></td>
              <td className="px-3 py-2 text-right text-[10px] font-semibold text-blue-600">Open →</td>
            </tr>
          ))}</tbody>
        </table>
      </Card>
      <div className="space-y-2 md:hidden">
        {res.map((r: any) => (
          <Card key={r.id} role="link" tabIndex={0} aria-label={`Open ${r.full_name} details`} className="cursor-pointer p-3 outline-none focus-visible:ring-2 focus-visible:ring-blue-500" onClick={() => onOpen(r.id)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onOpen(r.id); } }}>
            <div className="flex items-center gap-2"><span className="flex h-8 w-8 items-center justify-center rounded-full text-[11px] font-bold text-white" style={{ background: r.avatar_color || '#1e40af' }}>{initials(r.full_name)}</span>
              <div><div className="text-sm font-bold">{r.full_name}</div><div className="text-[10px] text-slate-400">{r.role_title || '—'} · {r.department || '—'}</div></div>
              <span className="flex-1" /><span className={cn('rounded-full px-2 py-0.5 text-[10px] font-semibold', TYPE_PILL[r.resource_type])}>{r.resource_type.replace('_', ' ')}</span></div>
            <div className="mt-1 text-[11px] text-slate-500">{r.skills.slice(0, 3).map((s: any) => s.skill_name).join(', ') || 'no skills'} · {r.weekly_capacity_hours}h/wk · util <b className={utilColor(r.active_allocation_pct)}>{r.active_allocation_pct == null ? '—' : r.active_allocation_pct + '%'}</b></div>
          </Card>
        ))}
      </div>
      {data && res.length === 0 && <EmptyState>No resources yet — use “Import Existing” or “+ Add Resource” above.</EmptyState>}
    </div>
  );
}

function heat(u: number | null, conflict: string | null) {
  if (conflict) return 'repeating-linear-gradient(45deg,#fef3c7,#fef3c7 4px,#f59e0b 4px,#f59e0b 8px)';
  if (u == null) return '#f3f4f6';
  if (u > 100) return '#fee2e2';
  if (u >= 96) return '#fef3c7';
  if (u >= 70) return '#d1fae5';
  if (u > 0) return '#dbeafe';
  return '#f3f4f6';
}
function CapacityTab() {
  const [data, setData] = useState<any>(null);
  const [bucket, setBucket] = useState<'week' | 'month'>('week');
  const [error, setError] = useState('');
  useEffect(() => { api<any>(`/resources/capacity?bucket=${bucket}&periods=${bucket === 'week' ? 12 : 6}`).then(setData).catch(reason => setError(String(reason))); }, [bucket]);
  if (!data) return error ? <ErrorState message={error} /> : <LoadingState />;
  return (
    <div>
      <div className="mb-3 flex gap-2">
        <button type="button" aria-pressed={bucket === 'week'} onClick={() => setBucket('week')} className={cn('rounded-lg border px-3 py-1.5 text-xs font-semibold', bucket === 'week' ? 'border-navy bg-navy text-white' : 'border-slate-200 text-slate-600')}>Weeks (12)</button>
        <button type="button" aria-pressed={bucket === 'month'} onClick={() => setBucket('month')} className={cn('rounded-lg border px-3 py-1.5 text-xs font-semibold', bucket === 'month' ? 'border-navy bg-navy text-white' : 'border-slate-200 text-slate-600')}>Months (6)</button>
      </div>
      <Card className="overflow-x-auto p-0">
        <table className="w-full min-w-[700px] border-collapse text-xs">
          <thead><tr className="border-b border-slate-200 text-left text-[10px] uppercase text-slate-400">
            <th className="sticky left-0 z-10 bg-white px-3 py-2">Resource</th>
            {data.buckets.map((b: any) => <th key={b.key} className="px-2 py-2 text-center tabular">{b.key.slice(5)}</th>)}
          </tr></thead>
          <tbody>{data.rows.map((r: any) => (
            <tr key={r.resource_id} className="border-b border-slate-100">
              <td className="sticky left-0 z-10 bg-white px-3 py-2 font-semibold">{r.name}</td>
              {r.cells.map((c: any) => (
                <td key={c.bucket} title={`${c.planned}h planned / ${c.net}h net${c.conflict ? ' — overlaps leave!' : ''}`} className="px-1 py-1 text-center tabular">
                  <div className="mx-auto flex h-7 w-full min-w-10 items-center justify-center rounded text-[10px] font-bold" style={{ background: heat(c.utilization_pct, c.conflict), color: c.utilization_pct != null && c.utilization_pct > 100 ? '#991b1b' : '#374151' }}>
                    {c.conflict ? 'Leave!' : c.utilization_pct == null ? '—' : c.utilization_pct + '%'}
                  </div>
                </td>
              ))}
            </tr>
          ))}</tbody>
        </table>
      </Card>
    </div>
  );
}

function ActualsTab() {
  const [selOwner, setSelOwner] = useState<Record<string, string>>({});
  const toast = useToast();
  const [act, setAct] = useState<any[] | null>(null);
  const [ov, setOv] = useState<any>(null);
  const [res, setRes] = useState<any[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    Promise.all([api<any[]>('/resources/actuals'), api<any>('/resources/overview'), api<any>('/resources')]).then(([actuals, overview, directory]) => {
      if (!active) return;
      setAct(actuals);
      setOv(overview);
      setRes(directory.resources || []);
    }).catch(reason => { if (active) setError(String(reason)); });
    return () => { active = false; };
  }, []);
  const flagPill: Record<string, string> = { on_plan: 'bg-emerald-100 text-emerald-700', unlogged: 'bg-amber-100 text-amber-800', unplanned_burn: 'bg-violet-100 text-violet-700', over_plan: 'bg-rose-100 text-rose-700' };
  const assign = async (g: any, username: string) => {
    const resource = res.find((item: any) => item.username === username) || res[0];
    if (!resource) {
      toast.push('error', 'No resource is available for assignment');
      return;
    }
    try {
      await api('/resources/reassign-owner', 'POST', { entity_type: g.entity_type, id: g.id, resource_id: resource.id });
      api<any>('/resources/overview').then(setOv).catch(reason => setError(String(reason)));
      toast.push('success', 'Owner assigned');
    } catch (reason) { toast.push('error', String(reason)); }
  };
  if (!act && !error) return <LoadingState />;
  return (
    <div className="space-y-4">
      {error && <ErrorState message={error} />}
      {act?.length === 0 && <EmptyState>No resource actuals are available.</EmptyState>}
      <Card className="overflow-x-auto p-0">
        <table className="w-full min-w-[760px] text-xs">
          <thead><tr className="border-b border-slate-200 text-left text-[10px] uppercase text-slate-400">{['Resource', 'Net capacity', 'Planned', 'Actual', 'Variance', 'Attainment', 'Status'].map(h => <th key={h} className="px-3 py-2">{h}</th>)}</tr></thead>
          <tbody>{(act || []).map((a: any) => (
            <tr key={a.resource_id} className="border-b border-slate-100">
              <td className="px-3 py-2 font-semibold">{a.name}</td>
              <td className="px-3 py-2 tabular">{a.net_capacity}h</td><td className="px-3 py-2 tabular">{a.planned}h</td><td className="px-3 py-2 tabular">{a.actual}h</td>
              <td className={cn('px-3 py-2 tabular', a.variance > 0 ? 'text-rose-600' : 'text-emerald-600')}>{a.variance > 0 ? '+' : ''}{a.variance}h</td>
              <td className="px-3 py-2 tabular">{a.attainment == null ? '—' : a.attainment + '%'}</td>
              <td className="px-3 py-2"><span className={cn('rounded-full px-2 py-0.5 text-[10px] font-semibold', flagPill[a.status_flag])}>{a.status_flag.replace('_', ' ')}</span></td>
            </tr>
          ))}</tbody>
        </table>
      </Card>
      {ov?.generic_owners?.length > 0 && (
        <Card className="p-4">
          <div className="mb-2 text-sm font-bold text-navy">Generic owner hygiene ({ov.generic_owners.length})</div>
          {ov.generic_owners.slice(0, 10).map((g: any) => (
            <div key={g.entity_type + g.id} className="mb-1 flex flex-wrap items-center gap-2 border-b border-slate-100 pb-1 text-xs">
              <span className="font-semibold">{g.title}</span><span className="text-slate-400">({g.entity_type}, owner: {g.current_owner || '—'})</span>
              <UserSelect ariaLabel={`New owner for ${g.title}`} value={selOwner[g.entity_type + g.id] || res[0]?.username || ''} onChange={value => setSelOwner({ ...selOwner, [g.entity_type + g.id]: value })} className="w-52" />
              <button type="button" onClick={() => assign(g, selOwner[g.entity_type + g.id] || res[0]?.username || '')} className="rounded bg-navy px-2 py-1 text-[10px] font-semibold text-white">Assign</button>
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}

export default function ResourcesView() {
  const toast = useToast();
  const [showAdd, setShowAdd] = useState(false);
  const [newR, setNewR] = useState({ full_name: '', role_title: '', resource_type: 'internal', weekly_capacity_hours: 40 });
  const [tab, setTab] = useState('Overview');
  const [drawerId, setDrawerId] = useState<string | null>(null);
  const [list, setList] = useState<any>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const loadList = useCallback(async () => {
    try {
      const data = await api<any>('/resources');
      setList(data);
      setError('');
    } catch (reason) { setError(String(reason)); }
  }, []);
  useEffect(() => { void loadList(); }, [loadList]);
  const importExisting = async () => {
    setBusy(true);
    setError('');
    try {
      const result = await api<any>('/resources/import-existing', 'POST', {});
      toast.push('success', `Imported ${result.imported_count || 0} resources`);
      await loadList();
    } catch (reason) {
      setError(String(reason));
      toast.push('error', String(reason));
    } finally { setBusy(false); }
  };
  const exportCsv = () => {
    try {
      const resources = list?.resources || [];
      if (!resources.length) {
        toast.push('info', 'No resources to export');
        return;
      }
      const rows = resources.map((r: any) => [r.id, r.full_name, r.resource_type, r.role_title, r.department, r.region, r.weekly_capacity_hours, r.active_allocation_pct ?? '', (r.skills || []).map((s: any) => s.skill_name).join(';')]);
      const csv = ['id,name,type,role,department,region,capacity_h,util_pct,skills', ...rows.map((r: any) => r.map((c: any) => `"${String(c).replace(/"/g, '""')}"`).join(','))].join('\n');
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'resources.csv';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (reason) { toast.push('error', String(reason)); }
  };
  const addResource = async () => {
    if (!newR.full_name.trim() || !Number.isFinite(newR.weekly_capacity_hours) || newR.weekly_capacity_hours <= 0) {
      setError('Name and a positive weekly capacity are required');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api('/resources', 'POST', { ...newR, full_name: newR.full_name.trim() });
      setShowAdd(false);
      setNewR({ full_name: '', role_title: '', resource_type: 'internal', weekly_capacity_hours: 40 });
      toast.push('success', 'Resource added');
      await loadList();
    } catch (reason) {
      setError(String(reason));
      toast.push('error', String(reason));
    } finally { setBusy(false); }
  };
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-bold text-navy">Resources {list && <span className="ml-1 rounded-full bg-navy/10 px-1.5 py-0.5 align-middle text-[10px] font-bold text-navy tabular">{list.resources.length}</span>}</h2>
        <span className="flex-1" />
        <RowActionMenu label="Resource actions" actions={[{ label: 'Import Existing', disabled: busy, onClick: importExisting }, { label: 'Export CSV', onClick: exportCsv }]} />
        <button type="button" onClick={() => setShowAdd(true)} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white">+ Add Resource</button>
      </div>
      {error && <div className="mb-3"><ErrorState message={error} /></div>}
      <div className="mb-4 flex flex-wrap gap-1">
        {['Overview', 'Directory & Skills', 'Capacity & Allocations', 'Planned vs Actuals'].map(t => (
          <button type="button" key={t} aria-pressed={tab === t} onClick={() => setTab(t)} className={cn('rounded-t-lg border border-b-0 px-3 py-1.5 text-xs font-semibold', tab === t ? 'border-slate-300 bg-white text-navy' : 'border-transparent text-slate-400 hover:text-slate-600')}>{t}</button>
        ))}
      </div>
      {tab === 'Overview' && <OverviewTab onJump={(t) => setTab(t === 'capacity' ? 'Capacity & Allocations' : 'Planned vs Actuals')} />}
      {tab === 'Directory & Skills' && <DirectoryTab onOpen={setDrawerId} />}
      {tab === 'Capacity & Allocations' && <CapacityTab />}
      {tab === 'Planned vs Actuals' && <ActualsTab />}
      {drawerId && <ResourceDrawer id={drawerId} onClose={() => setDrawerId(null)} />}
      {showAdd && (
        <Modal title="+ Add Resource" onClose={() => { if (!busy) setShowAdd(false); }} footer={<>
          <button type="button" disabled={busy} onClick={() => setShowAdd(false)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 disabled:opacity-40">Cancel</button>
          <button type="button" disabled={busy || !newR.full_name.trim() || newR.weekly_capacity_hours <= 0} onClick={addResource} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40">{busy ? 'Saving…' : 'Save'}</button>
        </>}>
          <FormField label="Full Name *"><input autoFocus value={newR.full_name} onChange={e => setNewR({ ...newR, full_name: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'} /></FormField>
          <FormField label="Role Title"><input value={newR.role_title} onChange={e => setNewR({ ...newR, role_title: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'} /></FormField>
          <FormField label="Type"><select value={newR.resource_type} onChange={e => setNewR({ ...newR, resource_type: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'}><option value="internal">Internal</option><option value="system_integrator">SI</option><option value="vendor">Vendor</option><option value="contractor">Contractor</option></select></FormField>
          <FormField label="Weekly capacity (h)"><input type="number" min="1" value={newR.weekly_capacity_hours} onChange={e => setNewR({ ...newR, weekly_capacity_hours: +e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'} /></FormField>
        </Modal>
      )}
    </div>
  );
}

function ResourceDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const [resource, setResource] = useState<any>(null);
  const [error, setError] = useState('');
  useEffect(() => { api<any>('/resources/' + id).then(setResource).catch(reason => setError(String(reason))); }, [id]);
  return (
    <Modal wide title={resource?.full_name || 'Resource details'} subtitle={resource ? `${resource.role_title || ''} ${resource.username ? '· @' + resource.username : ''}` : ''} onClose={onClose} footer={<button type="button" onClick={onClose} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">Close</button>}>
      {!resource && !error ? <LoadingState /> : error ? <ErrorState message={error} /> : resource && <div className="space-y-3 text-xs">
        <div className="flex items-center gap-3"><span className="flex h-11 w-11 items-center justify-center rounded-full text-sm font-bold text-white" style={{ background: resource.avatar_color || '#1e40af' }}>{initials(resource.full_name)}</span><div className="text-slate-500">{resource.weekly_capacity_hours}h/wk · {resource.currency} · bill {resource.hourly_bill_rate ?? '—'}/h</div></div>
        <section><div className="mb-1 text-xs font-bold text-navy">Skills</div><div className="flex flex-wrap gap-1">{resource.skills.map((skill: any) => <span key={skill.id} className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px]">{skill.skill_name} {'★'.repeat(skill.proficiency)}</span>)}</div></section>
        <section><div className="mb-1 text-xs font-bold text-navy">Allocations</div>{resource.allocations.length === 0 ? <EmptyState>No allocations.</EmptyState> : resource.allocations.map((allocation: any) => <div key={allocation.id} className="mb-1 rounded border border-slate-100 px-2 py-1 text-[11px]">{allocation.allocation_type} · {allocation.input_mode === 'pct' ? allocation.allocation_pct + '%' : allocation.hours_per_week + 'h/wk'} · {allocation.start_date} → {allocation.end_date}{allocation.program_name ? ' · ' + allocation.program_name : ''}</div>)}</section>
        <section><div className="mb-1 text-xs font-bold text-navy">Time off</div>{resource.time_off.length === 0 ? <EmptyState>No time off recorded.</EmptyState> : resource.time_off.map((timeOff: any) => <div key={timeOff.id} className="mb-1 text-[11px] text-slate-500">{timeOff.start_date} → {timeOff.end_date} · {timeOff.reason_type}</div>)}</section>
        <section><div className="mb-1 text-xs font-bold text-navy">Owned deliverables ({resource.owned_deliverables.length})</div>{resource.owned_deliverables.length === 0 ? <EmptyState>No owned deliverables.</EmptyState> : resource.owned_deliverables.slice(0, 8).map((deliverable: any) => <div key={deliverable.id} className="mb-1 text-[11px]">{deliverable.id} · {deliverable.title} <span className="text-slate-400">({deliverable.state})</span></div>)}</section>
      </div>}
    </Modal>
  );
}
