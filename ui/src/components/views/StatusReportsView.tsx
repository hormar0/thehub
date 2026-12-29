import { useEffect, useState } from 'react';
import { api, ApiError } from '../../lib/api';
import { Card, inputCls } from '../ui';
import { cn } from '../../utils';
import { Modal, useToast, FormField } from '../Dialog';
import RowActionMenu from '../RowActionMenu';
import UserSelect from '../UserSelect';
import { copyStatusSlide } from '../../lib/statusSlideExport';
import { Save, Plus, ArrowLeft } from 'lucide-react';

const RAG_PILL: Record<string, string> = { green: 'bg-emerald-100 text-emerald-700', amber: 'bg-amber-100 text-amber-800', red: 'bg-rose-100 text-rose-700' };
const RAG_DOT: Record<string, string> = { green: '#10B981', amber: '#F59E0B', red: '#EF4444' };

function Bullets({ items, onChange, editable }: { items: string[]; onChange: (v: string[]) => void; editable: boolean }) {
  return (
    <div className="space-y-1">
      {items.map((b, i) => (
        <div key={i} className="flex items-center gap-1.5">
          <span className="text-[11px] font-bold text-slate-400">{i + 1}.</span>
          {editable ? <input value={b} onChange={e => onChange(items.map((x, j) => j === i ? e.target.value : x))} className={inputCls + ' w-full py-1 text-[11px]'} /> : <span className="text-[11px]">{b}</span>}
          {editable && <button onClick={() => onChange(items.filter((_, j) => j !== i))} className="text-[10px] text-rose-500">✕</button>}
        </div>
      ))}
      {editable && <button onClick={() => onChange([...items, ''])} className="text-[10px] font-bold text-blue-600">+ add item</button>}
    </div>
  );
}

function ReportPage({ id, onBack, onChanged }: { id: string; onBack: () => void; onChanged: () => void }) {
  const toast = useToast();
  const [r, setR] = useState<any>(null);
  const [form, setForm] = useState<any>(null);
  const load = () => api<any>('/status-reports/' + id).then(d => { setR(d); setForm({ summary: d.summary, results: JSON.parse(d.results_achieved_json || '[]'), preview: JSON.parse(d.previewed_activities_json || '[]'), lead: d.lead_username }); }).catch(() => {});
  useEffect(() => { load(); }, [id]);
  if (!r || !form) return <div className="text-sm text-slate-400">Loading…</div>;
  const draft = r.status === 'draft';
  const save = async () => { await api('/status-reports/update', 'POST', { id: r.id, summary: form.summary, results_achieved: form.results, previewed_activities: form.preview, lead_username: form.lead }); toast.push('success', 'Draft saved ✓'); load(); onChanged(); };
  const freeze = async () => { await api('/status-reports/save', 'POST', { id: r.id }); toast.push('success', `Saved ${r.week_label} ✓`); load(); onChanged(); };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={onBack} className="btn-glass flex items-center gap-1 px-3 py-1.5 text-xs font-bold"><ArrowLeft size={13} /> Back to Overview</button>
        <span className="flex-1" />
        <RowActionMenu actions={[
          { label: 'Copy Slide to PPT', onClick: async () => { const h = await copyStatusSlide(r); toast.push('success', h === 'clipboard' ? 'Copied — Ctrl+V in PowerPoint' : 'PNG downloaded'); } },
          { label: 'Download Slide PNG (2×)', onClick: () => copyStatusSlide(r, 'download').then(() => toast.push('success', 'PNG downloaded')) },
        ]} />
        <button onClick={() => copyStatusSlide(r, 'download').then(() => toast.push('success', 'Hi-res PNG downloaded'))} className="btn-glass px-3 py-1.5 text-xs font-bold">Download PNG</button>
        <button onClick={() => window.print()} className="btn-glass px-3 py-1.5 text-xs font-bold">Print / PDF</button>
        {draft ? <button onClick={freeze} className="btn-glass-primary flex items-center gap-1 px-3 py-1.5 text-xs font-bold"><Save size={13} /> Save Week Report</button>
               : <button onClick={async () => { await api('/status-reports/reopen', 'POST', { id: r.id }); load(); onChanged(); }} className="btn-glass px-3 py-1.5 text-xs font-bold">Saved ✓ · Reopen</button>}
      </div>
      <Card className="p-5">
        <div className="rounded-2xl bg-navy p-4 text-white">
          <div className="text-lg font-extrabold">Weekly Status Report · {r.project_id} {r.project_name}</div>
          <div className="text-xs text-white/70">{r.week_label} ({r.week_start} → {r.week_end}) · Lead: {draft ? <span className="inline-block w-48 align-middle"><UserSelect value={form.lead} onChange={v => setForm({ ...form, lead: v })} /></span> : (r.lead_name || r.lead_username)}</div>
        </div>
        <div className="mt-3 flex items-center gap-3">
          <span className={cn('flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold', RAG_PILL[r.hub_rag] || RAG_PILL.green)}><span className="h-2 w-2 rounded-full" style={{ background: RAG_DOT[r.hub_rag] || '#10B981' }} />{r.hub_rag.toUpperCase()}</span>
          <span className="text-[11px] text-slate-500">{r.hub_rag_reason}{r.status === 'saved' ? ' · Frozen snapshot' : ''}</span>
        </div>
        <div className="mt-3">
          <div className="text-xs font-bold text-navy">Weekly Summary</div>
          {draft ? <textarea value={form.summary} onChange={e => setForm({ ...form, summary: e.target.value })} rows={2} className={inputCls + ' mt-1 w-full text-xs'} /> : <div className="mt-1 text-xs text-slate-600">{r.summary || '—'}</div>}
        </div>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div><div className="mb-1 text-xs font-bold text-navy">Results Achieved (Current Week)</div><Bullets items={form.results} onChange={v => setForm({ ...form, results: v })} editable={draft} /></div>
          <div><div className="mb-1 text-xs font-bold text-navy">Previewed Activities (Next Week)</div><Bullets items={form.preview} onChange={v => setForm({ ...form, preview: v })} editable={draft} /></div>
          <div><div className="mb-1 text-xs font-bold text-navy">Deliverables ({r.deliverables.length})</div>
            <table className="w-full text-[11px]"><thead><tr className="border-b text-left text-slate-400"><th>#</th><th>Description</th><th>Status</th></tr></thead>
            <tbody>{r.deliverables.map((d: any) => <tr key={d.id} className="border-b border-slate-100"><td>{d.id}</td><td className="max-w-40 truncate">{d.title}</td><td><span className={cn('rounded-full px-1.5 py-0.5 text-[9px] font-bold', RAG_PILL[d.rag])}>{d.status}</span></td></tr>)}</tbody></table>
          </div>
          <div><div className="mb-1 text-xs font-bold text-navy">RAID ({r.raid.length})</div>
            <table className="w-full text-[11px]"><thead><tr className="border-b text-left text-slate-400"><th>Type</th><th>Description</th><th>Severity</th></tr></thead>
            <tbody>{r.raid.map((x: any) => <tr key={x.id} className="border-b border-slate-100"><td>{x.type}</td><td className="max-w-40 truncate">{x.title}</td><td>{x.severity}</td></tr>)}</tbody></table>
          </div>
        </div>
        {draft && <div className="mt-4 text-right"><button onClick={save} className="btn-glass px-3 py-1.5 text-xs font-bold">Save Draft</button></div>}
      </Card>
    </div>
  );
}

export default function StatusReportsView() {
  const toast = useToast();
  const [d, setD] = useState<any>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [nf, setNf] = useState({ project_id: '', lead: '', copy: true });
  const [projects, setProjects] = useState<any[]>([]);
  const [programs, setPrograms] = useState<any[]>([]);
  const [f, setF] = useState({ program_id: '', project_id: '', week: '', q: '' });
  const load = () => {
    const p = new URLSearchParams(Object.fromEntries(Object.entries(f).filter(([, v]) => v)));
    api<any>('/status-reports' + (p.toString() ? '?' + p : '')).then(setD).catch(() => {});
    api<any>('/program').then(x => setProjects(x.projects || [])).catch(() => {});
    api<any[]>('/programs').then(setPrograms).catch(() => {});
  };
  useEffect(load, [JSON.stringify(f)]);
  useEffect(() => { if (showNew) api<any>('/program').then(x => setProjects(x.projects || [])).catch(() => {}); }, [showNew]);
  if (openId) return <ReportPage id={openId} onBack={() => setOpenId(null)} onChanged={load} />;
  const reports = d?.reports || [];
  const iso = (() => { const t = new Date(); const d0 = new Date(Date.UTC(t.getFullYear(), 0, 4)); return { y: t.getFullYear(), w: Math.ceil((((t.getTime() - d0.getTime()) / 86400000) + d0.getUTCDay() + 1) / 7) }; })();
  const weekOptions: string[] = [];
  for (let i = 0; i <= 10; i++) { const w = iso.w - i; if (w > 0) weekOptions.push(`${iso.y}-W${String(w).padStart(2, '0')}`); }
  const newReport = async () => {
    try {
      const r = await api<any>('/status-reports/create', 'POST', { project_id: nf.project_id, lead_username: nf.lead || undefined, copy_from_last_week: nf.copy });
      setShowNew(false); setOpenId(r.id); load();
    } catch (e: any) {
      if (e instanceof ApiError && e.data?.exists) { setShowNew(false); setOpenId(e.data.existing_id); }
      else toast.push('error', String(e));
    }
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div><h2 className="text-lg font-bold text-navy">Weekly Status Reports</h2><div className="text-[11px] text-slate-500">Weekly project status archive · integrated with live Hub RAG</div></div>
        <span className="flex-1" />
        <select value={f.program_id} onChange={e => setF({ ...f, program_id: e.target.value })} className={cn(inputCls, 'w-auto py-1.5 text-xs')}><option value="">All Programs</option>{programs.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        <select value={f.project_id} onChange={e => setF({ ...f, project_id: e.target.value })} className={cn(inputCls, 'w-auto py-1.5 text-xs')}><option value="">All Projects</option>{projects.map(p => <option key={p.id} value={p.id}>{p.id} · {p.name}</option>)}</select>
        <select value={f.week} onChange={e => setF({ ...f, week: e.target.value })} className={cn(inputCls, 'w-auto py-1.5 text-xs')}><option value="">All Weeks</option>{(d?.kpis?.available_weeks || weekOptions).map((w: string) => <option key={w}>{w}</option>)}</select>
        <input value={f.q} onChange={e => setF({ ...f, q: e.target.value })} placeholder="Search…" className={cn(inputCls, 'w-36 py-1.5 text-xs')} />
        <button onClick={() => setShowNew(true)} className="btn-glass-primary flex items-center gap-1 px-3 py-1.5 text-xs font-bold"><Plus size={13} /> New Weekly Report</button>
      </div>
      {d && <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        {[['Current Week', d.kpis.current_week_label], ['Saved This Week', `${d.kpis.saved_this_week} / ${d.kpis.total_projects}`], ['Hub RAG', `${d.kpis.rag_counts.green}G · ${d.kpis.rag_counts.amber}A · ${d.kpis.rag_counts.red}R`], ['Pending Drafts', d.kpis.pending_drafts]].map(([l, v]: any) => (
          <Card key={l} className="p-3"><div className="text-[9px] font-bold uppercase text-slate-400">{l}</div><div className="text-lg font-extrabold tabular text-navy">{v}</div></Card>
        ))}
      </div>}
      <Card className="overflow-x-auto p-0 hidden md:block">
        <div className="border-b border-slate-200 px-4 py-2 text-sm font-bold text-navy">Weekly Status Reports Overview (Latest Week First)</div>
        <table className="w-full min-w-[860px] text-xs">
          <thead><tr className="border-b border-slate-200 text-left text-[10px] uppercase text-slate-400">{['Week', 'Project & Program', 'Lead', 'Hub RAG', 'Weekly Summary', 'Status', 'Actions'].map(h => <th key={h} className="px-3 py-2">{h}</th>)}</tr></thead>
          <tbody>{reports.map((r: any) => (
            <tr key={r.id} className="border-b border-slate-100">
              <td className="px-3 py-2"><span className="rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-700">{r.week_label}</span></td>
              <td className="px-3 py-2"><div className="font-bold">{r.project_id} · {r.project_name}</div><div className="text-[10px] text-slate-400">{r.program_name}</div></td>
              <td className="px-3 py-2">{r.lead_name || r.lead_username}</td>
              <td className="px-3 py-2" title={r.hub_rag_reason}><span className={cn('flex w-fit items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-bold', RAG_PILL[r.hub_rag])}><span className="h-2 w-2 rounded-full" style={{ background: RAG_DOT[r.hub_rag] }} />{r.hub_rag.toUpperCase()}</span></td>
              <td className="max-w-52 truncate px-3 py-2 text-slate-500">{r.summary || '—'}</td>
              <td className="px-3 py-2">{r.status === 'saved' ? <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700">Saved ✓</span> : <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-700">Draft</span>}</td>
              <td className="px-3 py-2">
                <div className="flex gap-1">
                  <button onClick={() => setOpenId(r.id)} className="btn-glass px-2 py-1 text-[10px] font-bold">Open</button>
                  {r.status === 'draft' && <button onClick={async () => { await api('/status-reports/save', 'POST', { id: r.id }); toast.push('success', `Saved ${r.week_label}`); load(); }} className="btn-glass-primary px-2 py-1 text-[10px] font-bold">Save</button>}
                  <RowActionMenu actions={[
                    { label: 'Open 1-Pager', onClick: () => setOpenId(r.id) },
                    { label: 'Copy Slide to PPT', onClick: async () => { const h = await copyStatusSlide(r); toast.push('success', h === 'clipboard' ? 'Copied — Ctrl+V in PowerPoint' : 'PNG downloaded'); } },
                    ...(r.status === 'draft' ? [{ label: 'Save Week Report', onClick: async () => { await api('/status-reports/save', 'POST', { id: r.id }); toast.push('success', `Saved ${r.week_label}`); load(); } }] : []),
                  ]} />
                </div>
              </td>
            </tr>
          ))}</tbody>
        </table>
        {reports.length === 0 && <div className="p-6 text-center text-xs text-slate-400">No weekly reports yet — create one with + New Weekly Report.</div>}
      </Card>
      <div className="space-y-2 md:hidden">
        {reports.map((r: any) => (
          <Card key={r.id} className="p-3">
            <div className="flex items-center gap-2"><span className="rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-700">{r.week_label}</span><span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold', RAG_PILL[r.hub_rag])}>{r.hub_rag.toUpperCase()}</span><span className="flex-1" />{r.status === 'saved' ? <span className="text-[10px] font-bold text-emerald-700">Saved ✓</span> : <span className="text-[10px] font-bold text-sky-700">Draft</span>}</div>
            <div className="mt-1 text-xs font-bold">{r.project_name} · {r.lead_name || r.lead_username}</div>
            <div className="mt-2 flex gap-1"><button onClick={() => setOpenId(r.id)} className="btn-glass px-2 py-1 text-[10px] font-bold">Open</button>{r.status === 'draft' && <button onClick={async () => { await api('/status-reports/save', 'POST', { id: r.id }); load(); }} className="btn-glass-primary px-2 py-1 text-[10px] font-bold">Save</button>}</div>
          </Card>
        ))}
      </div>
      {showNew && (
        <Modal title="+ New Weekly Report" onClose={() => setShowNew(false)} footer={<>
          <button onClick={() => setShowNew(false)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">Cancel</button>
          <button onClick={newReport} disabled={!nf.project_id} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40">Create & Open</button>
        </>}>
          <FormField label="Project *"><select value={nf.project_id} onChange={e => { const p = projects.find(x => x.id === e.target.value); setNf({ ...nf, project_id: e.target.value, lead: p?.pm || nf.lead }); }} className={inputCls + ' w-full py-1.5 text-xs'}><option value="">— choose project —</option>{projects.map(p => <option key={p.id} value={p.id}>{p.id} · {p.name}</option>)}</select></FormField>
          <FormField label="ISO Week"><select defaultValue={`${iso.y}-W${String(iso.w).padStart(2, '0')}`} className={inputCls + ' w-full py-1.5 text-xs'}>{weekOptions.map((w: string) => <option key={w}>{w}</option>)}</select></FormField>
          <FormField label="Lead"><UserSelect value={nf.lead} onChange={v => setNf({ ...nf, lead: v })} /></FormField>
          <label className="flex items-center gap-2 text-[11px] font-semibold text-slate-600"><input type="checkbox" checked={nf.copy} onChange={e => setNf({ ...nf, copy: e.target.checked })} /> Carry over last week's Previewed Activities</label>
        </Modal>
      )}
    </div>
  );
}
