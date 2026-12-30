import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Plus, Save } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { cn, isoWeekInfo, stringArray } from '../../utils';
import { Card, EmptyState, ErrorState, LoadingState, inputCls } from '../ui';
import { FormField, Modal, useToast } from '../Dialog';
import RowActionMenu from '../RowActionMenu';
import UserSelect from '../UserSelect';
import { copyStatusSlide } from '../../lib/statusSlideExport';
import { publishBreadcrumb } from '../BreadcrumbBar';

const RAG_PILL: Record<string, string> = { green: 'bg-emerald-100 text-emerald-700', amber: 'bg-amber-100 text-amber-800', red: 'bg-rose-100 text-rose-700' };
const RAG_DOT: Record<string, string> = { green: '#10B981', amber: '#F59E0B', red: '#EF4444' };
const errorText = (reason: unknown) => reason instanceof ApiError ? String(reason.data?.error || reason.message) : String(reason);

function Bullets({ items, onChange, editable, label }: { items: string[]; onChange: (items: string[]) => void; editable: boolean; label: string }) {
  const id = useId();
  const nextId = useRef(0);
  const ids = useRef<string[]>([]);
  while (ids.current.length < items.length) ids.current.push(`${id}-${nextId.current++}`);
  if (ids.current.length > items.length) ids.current.length = items.length;
  const remove = (index: number) => {
    ids.current.splice(index, 1);
    onChange(items.filter((_, itemIndex) => itemIndex !== index));
  };
  return (
    <div className="space-y-1">
      {items.map((item, index) => <div key={ids.current[index]} className="flex items-center gap-1.5"><span className="text-[11px] font-bold text-slate-400">{index + 1}.</span>{editable ? <input aria-label={`${label} item ${index + 1}`} value={item} onChange={event => onChange(items.map((current, itemIndex) => itemIndex === index ? event.target.value : current))} className={inputCls + ' w-full py-1 text-[11px]'} /> : <span className="min-w-0 flex-1 break-words text-[11px]">{item}</span>}{editable && <button type="button" aria-label={`Remove ${label} item ${index + 1}`} onClick={() => remove(index)} className="rounded p-1 text-[10px] text-rose-500">✕</button>}</div>)}
      {editable && <button type="button" onClick={() => onChange([...items, ''])} className="rounded text-[10px] font-bold text-blue-600">+ Add item</button>}
    </div>
  );
}

function ReportPage({ id, onBack, onChanged }: { id: string; onBack: () => void; onChanged: () => void }) {
  const toast = useToast();
  const [report, setReport] = useState<any>(null);
  const [form, setForm] = useState<any>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    api<any>('/status-reports/' + id).then(data => {
      setReport(data);
      setForm({ summary: data.summary || '', results: stringArray(data.results_achieved_json), preview: stringArray(data.previewed_activities_json), lead: data.lead_username || '' });
    }).catch(reason => setError(errorText(reason)));
  }, [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!report) return;
    publishBreadcrumb({
      items: [{ label: 'Weekly Status Reports', view: 'status_reports', onClick: onBack }, { label: `${report.week_label} · ${report.project_name || report.project_id}` }],
      backLabel: 'Reports',
      onBack,
    });
  }, [report, onBack]);
  if (!report || !form) return error ? <ErrorState message={error} /> : <LoadingState />;
  const draft = report.status === 'draft';
  const rag = report.hub_rag || 'green';
  const saveDraft = async () => {
    await api('/status-reports/update', 'POST', { id: report.id, summary: form.summary, results_achieved: form.results, previewed_activities: form.preview, lead_username: form.lead });
  };
  const freeze = async () => {
    setBusy(true);
    setError('');
    try {
      if (draft) await saveDraft();
      await api('/status-reports/save', 'POST', { id: report.id });
      toast.push('success', `${report.week_label} saved and frozen`);
      load();
      onChanged();
    } catch (reason) { setError(errorText(reason)); } finally { setBusy(false); }
  };
  const exportSlide = async (mode: 'clipboard' | 'download') => {
    try {
      const result = await copyStatusSlide(report, mode);
      if (result === 'clipboard') toast.push('success', 'Copied — press Ctrl+V in PowerPoint');
    } catch (reason) { toast.push('error', errorText(reason)); }
  };
  return (
    <div className="min-w-0 space-y-3">
      {error && <ErrorState message={error} />}
      <div className="flex flex-wrap items-center justify-end gap-2"><RowActionMenu label="Report export actions" actions={[{ label: 'Copy Slide to PPT', onClick: () => exportSlide('clipboard') }, { label: 'Download Slide PNG (2×)', onClick: () => exportSlide('download') }, { label: 'Print / PDF', divider: true, onClick: () => window.print() }]} />{draft ? <button type="button" disabled={busy} onClick={freeze} className="btn-glass-primary flex items-center gap-1 px-3 py-1.5 text-xs font-bold disabled:opacity-40"><Save size={13} />Save Week Report</button> : <button type="button" disabled={busy} onClick={async () => { setBusy(true); try { await api('/status-reports/reopen', 'POST', { id: report.id }); load(); onChanged(); } catch (reason) { setError(errorText(reason)); } finally { setBusy(false); } }} className="btn-glass px-3 py-1.5 text-xs font-bold disabled:opacity-40">Saved ✓ · Reopen</button>}</div>
      <Card className="min-w-0 p-4 sm:p-5">
        <div className="rounded-2xl bg-navy p-4 text-white"><div className="break-words text-lg font-extrabold">Weekly Status Report · {report.project_id} {report.project_name}</div><div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-white/70"><span>{report.week_label} ({report.week_start} → {report.week_end})</span><span>·</span><span>Lead:</span>{draft ? <span className="inline-block w-48 max-w-full align-middle"><UserSelect ariaLabel="Report lead" value={form.lead} onChange={value => setForm({ ...form, lead: value })} /></span> : <span>{report.lead_name || report.lead_username}</span>}</div></div>
        <div className="mt-3 flex flex-wrap items-center gap-3"><span className={cn('flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold', RAG_PILL[rag] || RAG_PILL.green)}><span className="h-2 w-2 rounded-full" style={{ background: RAG_DOT[rag] || RAG_DOT.green }} />{rag.toUpperCase()}</span><span className="min-w-0 flex-1 text-[11px] text-slate-500">{report.hub_rag_reason}{report.status === 'saved' ? ' · Frozen snapshot' : ' · Live Hub RAG'}</span></div>
        <div className="mt-3"><div className="text-xs font-bold text-navy">Weekly Summary</div>{draft ? <textarea aria-label="Weekly summary" value={form.summary} onChange={event => setForm({ ...form, summary: event.target.value })} rows={3} className={inputCls + ' mt-1 text-xs'} /> : <div className="mt-1 whitespace-pre-wrap break-words text-xs text-slate-600">{report.summary || '—'}</div>}</div>
        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2"><section><div className="mb-1 text-xs font-bold text-navy">Results Achieved (Current Week)</div><Bullets label="Result" items={form.results} onChange={value => setForm({ ...form, results: value })} editable={draft} /></section><section><div className="mb-1 text-xs font-bold text-navy">Previewed Activities (Next Week)</div><Bullets label="Previewed activity" items={form.preview} onChange={value => setForm({ ...form, preview: value })} editable={draft} /></section>
          <section className="min-w-0"><div className="mb-1 text-xs font-bold text-navy">Deliverables ({report.deliverables.length})</div><div className="max-w-full overflow-x-auto"><table className="w-full min-w-[360px] text-[11px]"><thead><tr className="border-b text-left text-slate-400"><th>ID</th><th>Description</th><th>Status</th></tr></thead><tbody>{report.deliverables.map((item: any) => <tr key={item.id} className="border-b border-slate-100"><td>{item.id}</td><td className="max-w-40 truncate">{item.title}</td><td><span className={cn('rounded-full px-1.5 py-0.5 text-[9px] font-bold', RAG_PILL[item.rag] || RAG_PILL.green)}>{item.status}</span></td></tr>)}</tbody></table></div></section>
          <section className="min-w-0"><div className="mb-1 text-xs font-bold text-navy">RAID ({report.raid.length})</div><div className="max-w-full overflow-x-auto"><table className="w-full min-w-[360px] text-[11px]"><thead><tr className="border-b text-left text-slate-400"><th>Type</th><th>Description</th><th>Severity</th></tr></thead><tbody>{report.raid.map((item: any) => <tr key={item.id} className="border-b border-slate-100"><td>{item.type}</td><td className="max-w-40 truncate">{item.title}</td><td>{item.severity}</td></tr>)}</tbody></table></div></section>
        </div>
        {draft && <div className="mt-4 flex justify-end"><button type="button" disabled={busy} onClick={async () => { setBusy(true); try { await saveDraft(); toast.push('success', 'Draft saved'); load(); onChanged(); } catch (reason) { setError(errorText(reason)); } finally { setBusy(false); } }} className="btn-glass px-3 py-1.5 text-xs font-bold disabled:opacity-40">Save Draft</button></div>}
      </Card>
    </div>
  );
}

export default function StatusReportsView() {
  const toast = useToast();
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [newForm, setNewForm] = useState({ project_id: '', lead: '' });
  const [projects, setProjects] = useState<any[]>([]);
  const [programs, setPrograms] = useState<any[]>([]);
  const [filters, setFilters] = useState({ program_id: '', project_id: '', week: '', q: '' });
  const load = useCallback(() => {
    const params = new URLSearchParams(Object.fromEntries(Object.entries(filters).filter(([, value]) => value)));
    api<any>('/status-reports' + (params.toString() ? '?' + params : '')).then(setData).catch(reason => setError(errorText(reason)));
    api<any>('/program').then(result => setProjects(result.projects || [])).catch(reason => setError(errorText(reason)));
    api<any[]>('/programs').then(setPrograms).catch(reason => setError(errorText(reason)));
  }, [filters]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (!openId) publishBreadcrumb(null); }, [openId]);
  if (openId) return <ReportPage id={openId} onBack={() => setOpenId(null)} onChanged={load} />;
  const reports = [...(data?.reports || [])].sort((a, b) => b.iso_year - a.iso_year || b.iso_week - a.iso_week || a.project_id.localeCompare(b.project_id));
  const currentWeek = isoWeekInfo();
  const createReport = async () => {
    try {
      const result = await api<any>('/status-reports/create', 'POST', { project_id: newForm.project_id, lead_username: newForm.lead || undefined });
      setShowNew(false);
      setOpenId(result.id);
      toast.push('success', result.copied_from ? 'Report created from the exact previous ISO week' : 'Report created');
      load();
    } catch (reason) {
      if (reason instanceof ApiError && reason.data?.exists) {
        setShowNew(false);
        setOpenId(reason.data.existing_id);
      } else toast.push('error', errorText(reason));
    }
  };
  const quickSave = async (report: any) => {
    try {
      await api('/status-reports/save', 'POST', { id: report.id });
      toast.push('success', `${report.week_label} saved and frozen`);
      load();
    } catch (reason) { toast.push('error', errorText(reason)); }
  };
  const exportSlide = async (report: any, mode: 'clipboard' | 'download') => {
    try {
      const result = await copyStatusSlide(report, mode);
      if (result === 'clipboard') toast.push('success', 'Copied — press Ctrl+V in PowerPoint');
    } catch (reason) { toast.push('error', errorText(reason)); }
  };
  const rowActions = (report: any) => [
    { label: 'Open 1-Pager', onClick: () => setOpenId(report.id) },
    { label: 'Copy Slide to PPT', onClick: () => exportSlide(report, 'clipboard') },
    { label: 'Download Slide PNG (2×)', onClick: () => exportSlide(report, 'download') },
  ];
  return (
    <div className="min-w-0 space-y-4">
      {error && <ErrorState message={error} />}
      <div className="flex flex-wrap items-center gap-2"><div><h2 className="text-lg font-bold text-navy">Weekly Status Reports</h2><div className="text-[11px] text-slate-500">Newest ISO week first · live RAG for drafts · frozen snapshots after Save</div></div><span className="flex-1" /><button type="button" onClick={() => setShowNew(true)} className="btn-glass-primary flex items-center gap-1 px-3 py-1.5 text-xs font-bold"><Plus size={13} />New Weekly Report</button></div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4"><select aria-label="Program filter" value={filters.program_id} onChange={event => setFilters({ ...filters, program_id: event.target.value })} className={inputCls + ' py-1.5 text-xs'}><option value="">All Programs</option>{programs.map(program => <option key={program.id} value={program.id}>{program.name}</option>)}</select><select aria-label="Project filter" value={filters.project_id} onChange={event => setFilters({ ...filters, project_id: event.target.value })} className={inputCls + ' py-1.5 text-xs'}><option value="">All Projects</option>{projects.map(project => <option key={project.id} value={project.id}>{project.id} · {project.name}</option>)}</select><select aria-label="ISO week filter" value={filters.week} onChange={event => setFilters({ ...filters, week: event.target.value })} className={inputCls + ' py-1.5 text-xs'}><option value="">All Weeks</option>{(data?.kpis?.available_weeks || []).map((week: string) => <option key={week}>{week}</option>)}</select><input aria-label="Search reports" value={filters.q} onChange={event => setFilters({ ...filters, q: event.target.value })} placeholder="Search…" className={inputCls + ' py-1.5 text-xs'} /></div>
      {data && <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">{[['Current Week', data.kpis.current_week_label], ['Saved This Week', `${data.kpis.saved_this_week} / ${data.kpis.total_projects}`], ['Hub RAG', `${data.kpis.rag_counts.green}G · ${data.kpis.rag_counts.amber}A · ${data.kpis.rag_counts.red}R`], ['Pending Drafts', data.kpis.pending_drafts]].map(([label, value]) => <Card key={label} className="p-3"><div className="text-[9px] font-bold uppercase text-slate-500">{label}</div><div className="text-lg font-extrabold tabular text-navy">{value}</div></Card>)}</div>}
      {!data && !error ? <LoadingState /> : reports.length === 0 ? <EmptyState>No weekly reports yet. Create one with New Weekly Report.</EmptyState> : <>
        <Card className="hidden min-w-0 overflow-hidden p-0 md:block"><div className="border-b border-slate-200 px-4 py-2 text-sm font-bold text-navy">Weekly Status Reports Overview (Latest Week First)</div><div className="max-w-full overflow-x-auto"><table className="w-full min-w-[860px] text-xs"><thead><tr className="border-b border-slate-200 text-left text-[10px] uppercase text-slate-400">{['Week', 'Project & Program', 'Lead', 'Hub RAG', 'Weekly Summary', 'Status', 'Actions'].map(header => <th key={header} className="px-3 py-2">{header}</th>)}</tr></thead><tbody>{reports.map((report: any) => <tr key={report.id} className="border-b border-slate-100"><td className="px-3 py-2"><span className="rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-700">{report.week_label}</span></td><td className="px-3 py-2"><button type="button" onClick={() => setOpenId(report.id)} className="text-left font-bold text-navy hover:underline">{report.project_id} · {report.project_name}</button><div className="text-[10px] text-slate-400">{report.program_name}</div></td><td className="px-3 py-2">{report.lead_name || report.lead_username}</td><td className="px-3 py-2" title={report.hub_rag_reason}><span className={cn('flex w-fit items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-bold', RAG_PILL[report.hub_rag] || RAG_PILL.green)}><span className="h-2 w-2 rounded-full" style={{ background: RAG_DOT[report.hub_rag] }} />{(report.hub_rag || 'green').toUpperCase()}</span></td><td className="max-w-52 truncate px-3 py-2 text-slate-500">{report.summary || '—'}</td><td className="px-3 py-2">{report.status === 'saved' ? <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700">Saved ✓</span> : <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-700">Draft</span>}</td><td className="px-3 py-2"><div className="flex items-center justify-end gap-1">{report.status === 'draft' && <button type="button" onClick={() => quickSave(report)} className="btn-glass-primary px-2 py-1 text-[10px] font-bold">Save</button>}<RowActionMenu label={`Actions for ${report.project_id} ${report.week_label}`} actions={rowActions(report)} /></div></td></tr>)}</tbody></table></div></Card>
        <div className="space-y-2 md:hidden">{reports.map((report: any) => <Card key={report.id} className="min-w-0 p-3"><div className="flex flex-wrap items-center gap-2"><span className="rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-700">{report.week_label}</span><span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold', RAG_PILL[report.hub_rag] || RAG_PILL.green)}>{(report.hub_rag || 'green').toUpperCase()}</span><span className="flex-1" />{report.status === 'saved' ? <span className="text-[10px] font-bold text-emerald-700">Saved ✓</span> : <span className="text-[10px] font-bold text-sky-700">Draft</span>}</div><button type="button" onClick={() => setOpenId(report.id)} className="mt-1 break-words text-left text-xs font-bold text-navy">{report.project_name} · {report.lead_name || report.lead_username}</button><div className="mt-2 flex items-center justify-end gap-1">{report.status === 'draft' && <button type="button" onClick={() => quickSave(report)} className="btn-glass-primary px-2 py-1 text-[10px] font-bold">Save</button>}<RowActionMenu label={`Actions for ${report.project_id} ${report.week_label}`} actions={rowActions(report)} /></div></Card>)}</div>
      </>}
      {showNew && <Modal title="New Weekly Report" onClose={() => setShowNew(false)} footer={<><button type="button" onClick={() => setShowNew(false)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">Cancel</button><button type="button" onClick={createReport} disabled={!newForm.project_id} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40">Create & Open</button></>}><FormField label="Project *"><select value={newForm.project_id} onChange={event => { const project = projects.find(item => item.id === event.target.value); setNewForm({ project_id: event.target.value, lead: project?.pm || newForm.lead }); }} className={inputCls + ' py-1.5 text-xs'}><option value="">— choose project —</option>{projects.map(project => <option key={project.id} value={project.id}>{project.id} · {project.name}</option>)}</select></FormField><FormField label="ISO Week"><input readOnly value={currentWeek.label} className={inputCls + ' py-1.5 text-xs'} /></FormField><FormField label="Lead"><UserSelect ariaLabel="New report lead" value={newForm.lead} onChange={value => setNewForm({ ...newForm, lead: value })} /></FormField><p className="rounded-lg bg-blue-50 p-3 text-[11px] text-blue-800">The exact previous ISO week’s summary, results, previewed activities, and lead are always copied when available, including across year boundaries.</p></Modal>}
    </div>
  );
}
