import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { Card, EmptyState, ErrorState, LoadingState, inputCls } from '../ui';
import { cn } from '../../utils';
import { useHub } from '../../store/HubContext';
import { Modal, FormField, useToast } from '../Dialog';
import RowActionMenu from '../RowActionMenu';
import UserSelect from '../UserSelect';
import CopyChartButton from '../CopyChartButton';
import { Plus, Pencil } from 'lucide-react';
import { publishBreadcrumb } from '../BreadcrumbBar';

const RAG_PILL: Record<string, string> = { green: 'bg-emerald-100 text-emerald-700', amber: 'bg-amber-100 text-amber-800', red: 'bg-rose-100 text-rose-700' };
const SAP_ORDER = ['Discover', 'Prepare', 'Explore', 'Realize', 'Deploy', 'Run'];

export default function ProjectDashboardView({ projectId }: { projectId: string | null }) {
  const { dispatch } = useHub();
  const toast = useToast();
  const [d, setD] = useState<any>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [delOpen, setDelOpen] = useState(false);
  const [edit, setEdit] = useState<any>({});
  const [newDel, setNewDel] = useState({ title: '', owner: '', due_date: '', gate_id: '' });
  const chartRef = useRef<SVGSVGElement>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    if (!projectId) return;
    api<any>('/projects/' + projectId + '/dashboard').then(result => { setD(result); setError(''); }).catch(reason => setError(String(reason)));
  }, [projectId]);
  useEffect(() => { setD(null); load(); }, [load]);
  useEffect(() => {
    if (!d?.project) return;
    publishBreadcrumb({
      items: [
        { label: 'Program Overview', view: 'home' },
        { label: 'Projects', view: 'projects' },
        ...(d.program?.name ? [{ label: d.program.name, view: 'roadmap' as const }] : []),
        { label: d.project.name },
      ],
      backLabel: 'Back',
      onBack: () => dispatch({ type: 'backFromProject' }),
    });
  }, [d, dispatch]);
  if (!projectId) return <EmptyState>No project selected.</EmptyState>;
  if (!d) return error ? <ErrorState message={error} /> : <LoadingState label="Loading project…" />;
  const p = d.project, k = d.kpis;
  const ragLabel = d.calculated_rag === 'red' ? 'DELAYED' : d.calculated_rag === 'amber' ? 'AT RISK' : 'ON TRACK';
  const saveProject = async () => {
    try {
      await api('/program/projects/update', 'POST', { id: p.id, ...edit });
      setEditOpen(false);
      toast.push('success', 'Project saved');
      load();
    } catch (reason) { toast.push('error', String(reason)); }
  };
  const addDel = async () => {
    try {
      await api('/deliverables/add', 'POST', { ...newDel, project_id: p.id });
      setDelOpen(false);
      setNewDel({ title: '', owner: '', due_date: '', gate_id: '' });
      toast.push('success', 'Deliverable added');
      load();
    } catch (reason) { toast.push('error', String(reason)); }
  };
  return (
    <div className="min-w-0 space-y-4">
      {error && <ErrorState message={error} />}
      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-end gap-2">
          <RowActionMenu actions={[
            { label: 'Edit Project & Charter', icon: Pencil, onClick: () => { setEdit({ name: p.name, pm: p.pm, sap_phase: p.sap_phase, status: p.status, start_date: p.start_date, end_date: p.end_date, department: p.department || '', region: p.region || '' }); setEditOpen(true); } },
            { label: '+ New Deliverable', icon: Plus, onClick: () => setDelOpen(true) },
            { label: 'Open Weekly Status Reports', onClick: () => dispatch({ type: 'setView', view: 'status_reports' }) },
          ]} />
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <h1 className="text-lg font-extrabold text-navy">{p.id} · {p.name}</h1>
          <span className={cn('rounded-full px-2.5 py-1 text-[10px] font-bold', RAG_PILL[d.calculated_rag])}>{ragLabel}</span>
          {d.program && <span className="rounded-full bg-navy/10 px-2 py-0.5 text-[10px] font-bold text-navy">{d.program.name}</span>}
          {d.customer && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">🏢 {d.customer.name}</span>}
          <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-700">{p.sap_phase || p.phase_name || '—'}</span>
          <span className="text-[11px] text-slate-500">PM: {p.pm || '—'} · {p.start_date || ''} → {p.end_date || ''}</span>
        </div>
      </Card>
      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
        {[['Progress', k.progress_pct + '%'], ['Deliverables', `${k.completed_deliverables}/${k.total_deliverables}`], ['Delayed Items', k.delayed_deliverables], ['Gates Touched', k.gates_touched], ['Open Risks', k.open_risks], ['Critical Risks', k.critical_risks], ['Planned Hours', k.planned_hours + 'h'], ['Actual Hours', k.actual_hours + 'h']].map(([l, v]: any) => (
          <Card key={l} className="p-3"><div className="flex items-center gap-1.5 text-[9px] font-bold uppercase text-slate-400">{(l === 'Delayed Items' && k.delayed_deliverables > 0) || (l === 'Critical Risks' && k.critical_risks > 0) ? <span className={cn('h-2 w-2 rounded-full', l === 'Delayed Items' ? 'bg-amber-400' : 'bg-rose-400')} /> : null}{l}</div><div className="text-lg font-extrabold tabular text-navy">{v}</div></Card>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <div className="mb-2 flex items-center"><div className="text-sm font-bold text-navy">SAP Activate Timeline</div><span className="flex-1" /><CopyChartButton svgRef={chartRef} title="SAP Timeline" slug="sap-timeline" /></div>
          <svg ref={chartRef} viewBox="0 0 600 90" className="w-full">
            {SAP_ORDER.map((s, i) => {
              const active = (p.sap_phase || '').toLowerCase().startsWith(s.toLowerCase().slice(0, 3)) || p.sap_phase === s;
              const x = 10 + i * 98;
              return <g key={s}><rect x={x} y={25} width={88} height={34} rx={9} fill={active ? '#2563EB' : 'rgba(255,255,255,0.7)'} stroke={active ? '#2563EB' : 'rgba(255,255,255,0.9)'} /><text x={x + 44} y={46} textAnchor="middle" fontSize="11" fontWeight="bold" fill={active ? '#fff' : '#28374F'}>{s}</text>{i < SAP_ORDER.length - 1 && <text x={x + 93} y={46} fontSize="12" fill="#94a3b8">→</text>}</g>;
            })}
          </svg>
          <div className="mt-3 text-xs text-slate-500">Latest status: <b>{d.recent_status_reports[0]?.week_label || '—'}</b> {d.recent_status_reports[0] && <span className={cn('ml-1 rounded-full px-2 py-0.5 text-[10px] font-bold', RAG_PILL[d.recent_status_reports[0].hub_rag])}>{d.recent_status_reports[0].hub_rag.toUpperCase()}</span>} {d.recent_status_reports[0]?.summary || ''}</div>
          <div className="mt-1 flex flex-wrap gap-1">{d.gates.slice(0, 6).map((g: any) => <span key={g.id} className="rounded-full border border-white/70 bg-white/60 px-2 py-0.5 text-[10px] font-semibold">◆ {g.id} {g.scheduled_date || ''}</span>)}</div>
        </Card>
        <Card className="p-4">
          <div className="mb-2 text-sm font-bold text-navy">Hours by Month</div>
          <svg viewBox="0 0 300 110" className="w-full">
            {(() => { const m = Math.max(...(d.hours_by_month || []).map((h: any) => h.hours), 1); return (d.hours_by_month || []).map((h: any, i: number) => { const x = 15 + i * 24; const y = 95 - (h.hours / m) * 75; return <g key={h.label}><rect x={x} y={y} width={14} height={95 - y} rx={3} fill="#2563EB" /><text x={x + 7} y={106} textAnchor="middle" fontSize="8" fill="#64748B">{h.label.slice(5)}</text></g>; }); })()}
          </svg>
          <div className="mt-2 space-y-1">{d.raid.slice(0, 5).map((r: any) => <div key={r.id} className="flex items-center gap-2 text-[11px]"><span className={cn('h-2 w-2 rounded-full', r.severity === 'very_high' || r.severity === 'critical' ? 'bg-rose-500' : r.severity === 'high' ? 'bg-amber-400' : 'bg-emerald-500')} /><span className="truncate">{r.title}</span><span className="ml-auto text-slate-400">{r.status}</span></div>)}</div>
        </Card>
      </div>
      <Card className="overflow-x-auto p-0">
        <div className="flex items-center border-b border-slate-200 px-4 py-2"><div className="text-sm font-bold text-navy">Deliverables ({d.deliverables.length})</div><span className="flex-1" /><span className="text-[10px] text-slate-500">Use the row menu above to add a deliverable</span></div>
        <table className="w-full min-w-[760px] text-xs">
          <thead><tr className="border-b border-slate-200 text-left text-[10px] uppercase text-slate-400">{['ID', 'Deliverable', 'Owner', 'Gate', 'Due', 'State', 'Evidence'].map(h => <th key={h} className="px-3 py-2">{h}</th>)}</tr></thead>
          <tbody>{d.deliverables.map((x: any) => (
            <tr key={x.id} className="border-b border-slate-100"><td className="px-3 py-2">{x.id}</td><td className="max-w-56 truncate px-3 py-2 font-semibold">{x.title}</td><td className="px-3 py-2">{x.owner || '—'}</td><td className="px-3 py-2">{x.gate_id}</td><td className="px-3 py-2 tabular">{x.due_date}</td><td className="px-3 py-2"><span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold', x.state === 'blocked' ? 'bg-rose-100 text-rose-700' : ['completed','accepted','approved','verified'].includes(x.state) ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600')}>{x.state}</span></td><td className="px-3 py-2">{x.evidence_ref ? '✓' : '—'}</td></tr>
          ))}</tbody>
        </table>
      </Card>
      {editOpen && (
        <Modal wide title={`Edit ${p.id}`} onClose={() => setEditOpen(false)} footer={<><button type="button" onClick={() => setEditOpen(false)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">Cancel</button><button type="button" onClick={saveProject} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white">Save</button></>}>
          <div className="grid grid-cols-2 gap-2">
            <FormField label="Name"><input value={edit.name || ''} onChange={e => setEdit({ ...edit, name: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'} /></FormField>
            <FormField label="PM"><UserSelect value={edit.pm || ''} onChange={v => setEdit({ ...edit, pm: v })} onlyTimeReporters={false} /></FormField>
            <FormField label="SAP Phase"><select value={edit.sap_phase || ''} onChange={e => setEdit({ ...edit, sap_phase: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'}>{SAP_ORDER.map(s => <option key={s}>{s}</option>)}</select></FormField>
            <FormField label="Status"><select value={edit.status || ''} onChange={e => setEdit({ ...edit, status: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'}><option>planned</option><option>active</option><option>in_progress</option><option>completed</option><option>on_hold</option><option>closed</option></select></FormField>
            <FormField label="Start"><input type="date" value={edit.start_date || ''} onChange={e => setEdit({ ...edit, start_date: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'} /></FormField>
            <FormField label="End"><input type="date" value={edit.end_date || ''} onChange={e => setEdit({ ...edit, end_date: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'} /></FormField>
            <FormField label="Department"><input value={edit.department || ''} onChange={e => setEdit({ ...edit, department: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'} /></FormField>
            <FormField label="Region"><input value={edit.region || ''} onChange={e => setEdit({ ...edit, region: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'} /></FormField>
          </div>
        </Modal>
      )}
      {delOpen && (
        <Modal title="+ New Deliverable" onClose={() => setDelOpen(false)} footer={<><button type="button" onClick={() => setDelOpen(false)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">Cancel</button><button type="button" onClick={addDel} disabled={!newDel.title} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40">Add</button></>}>
          <FormField label="Title *"><input autoFocus value={newDel.title} onChange={e => setNewDel({ ...newDel, title: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'} /></FormField>
          <FormField label="Owner"><UserSelect value={newDel.owner} onChange={v => setNewDel({ ...newDel, owner: v })} /></FormField>
          <FormField label="Due date"><input type="date" value={newDel.due_date} onChange={e => setNewDel({ ...newDel, due_date: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'} /></FormField>
        </Modal>
      )}
    </div>
  );
}
