import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '../../lib/api';
import { cn, parseDurationHours } from '../../utils';
import { Card, EmptyState, ErrorState, LoadingState, inputCls } from '../ui';
import { FormField, Modal } from '../Dialog';
import RowActionMenu from '../RowActionMenu';
import PeriodOverview from './PeriodOverview';
import UserSelect from '../UserSelect';
import GanttOverview from './GanttOverview';
import { publishBreadcrumb } from '../BreadcrumbBar';

const errorText = (reason: unknown) => reason instanceof ApiError ? String(reason.data?.error || reason.message) : String(reason);
const fmtHm = (hours: number) => { const minutes = Math.round((hours || 0) * 60); return `${Math.floor(minutes / 60)}h ${minutes % 60}m`; };
const fmtMoney = (value: number, currency = 'SEK') => `${(value || 0).toLocaleString('sv-SE', { maximumFractionDigits: 0 })} ${currency}`;
const secondaryCls = 'rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600';
const primaryCls = 'rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40';

function NewPeriodModal({ onClose, onCreated, prefill }: { onClose: () => void; onCreated: (id: string) => void; prefill?: { year: number; month: number; week?: string } }) {
  const now = new Date();
  const [programs, setPrograms] = useState<any[]>([]);
  const [contracts, setContracts] = useState<any[]>([]);
  const [programId, setProgramId] = useState('');
  const [contractId, setContractId] = useState('');
  const [year, setYear] = useState(prefill?.year ?? now.getFullYear());
  const [month, setMonth] = useState(prefill?.month ?? now.getMonth() + 1);
  const [worker, setWorker] = useState('');
  const [allocated, setAllocated] = useState('');
  const [error, setError] = useState('');
  const [duplicate, setDuplicate] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<any[]>('/programs').then(result => setPrograms((result || []).filter(program => program.status !== 'archived'))).catch(reason => setError(errorText(reason)));
    api<any[]>('/contracts?status=active').then(result => setContracts(result || [])).catch(reason => setError(errorText(reason)));
  }, []);
  const linked = useMemo(() => contracts.filter(contract => (programs.find(program => program.id === programId)?.contract_ids || []).includes(contract.id)), [contracts, programs, programId]);
  const daysInMonth = new Date(year, month, 0).getDate();
  const periodStart = `${year}-${String(month).padStart(2, '0')}-01`;
  const periodEnd = `${year}-${String(month).padStart(2, '0')}-${daysInMonth}`;
  const selectedContract = contracts.find(contract => contract.id === contractId);
  const submit = async (newVersion = false) => {
    setBusy(true);
    setError('');
    setDuplicate(null);
    try {
      const result = await api<any>('/timereports/add', 'POST', { program_id: programId, contract_id: contractId, period: periodStart.slice(0, 7), period_start: periodStart, period_end: periodEnd, worker_name: worker || undefined, allocated_hours: allocated ? Number(allocated) : undefined, create_new_version: newVersion });
      onCreated(result.id);
    } catch (reason) {
      if (reason instanceof ApiError && reason.data?.id) setDuplicate(reason.data);
      else setError(errorText(reason));
    } finally { setBusy(false); }
  };
  return (
    <Modal title="New Period" onClose={onClose} footer={<><button type="button" onClick={onClose} className={secondaryCls}>Cancel</button><button type="button" onClick={() => submit(false)} disabled={busy || !programId || !contractId} className={primaryCls}>{busy ? 'Creating…' : 'Create period'}</button></>}>
      {programs.length === 0 && <div className="mb-2 rounded-lg bg-amber-50 p-2 text-[11px] text-amber-800">No programs yet. Create one in Settings first.</div>}
      <FormField label="Program *"><select value={programId} onChange={event => { setProgramId(event.target.value); setContractId(''); }} className={inputCls + ' py-1.5 text-xs'}><option value="">— choose program —</option>{programs.map(program => <option key={program.id} value={program.id}>{program.name}</option>)}</select></FormField>
      <FormField label="Contract * (linked to program)"><select value={contractId} onChange={event => { setContractId(event.target.value); const contract = contracts.find(item => item.id === event.target.value); const programIds = String(contract?.program_ids || '').split(',').filter(Boolean); if (programIds.length === 1) setProgramId(programIds[0]); }} className={inputCls + ' py-1.5 text-xs'}><option value="">— choose contract —</option>{(programId ? linked : contracts).map(contract => <option key={contract.id} value={contract.id}>{contract.name} ({contract.supplier_contract_id || contract.id})</option>)}</select></FormField>
      <div className="grid grid-cols-2 gap-2"><FormField label="Month"><select value={month} onChange={event => setMonth(Number(event.target.value))} className={inputCls + ' py-1.5 text-xs'}>{Array.from({ length: 12 }, (_, index) => index + 1).map(monthNumber => <option key={monthNumber} value={monthNumber}>{new Date(2000, monthNumber - 1).toLocaleDateString('en-GB', { month: 'long' })}</option>)}</select></FormField><FormField label="Year"><select value={year} onChange={event => setYear(Number(event.target.value))} className={inputCls + ' py-1.5 text-xs'}>{Array.from({ length: 5 }, (_, index) => now.getFullYear() - 2 + index).map(option => <option key={option}>{option}</option>)}</select></FormField></div>
      <div className="mb-2 rounded-lg bg-slate-50 px-2 py-1 text-[11px] tabular text-slate-500">Period: {periodStart} → {periodEnd}</div>
      <FormField label="Worker"><UserSelect ariaLabel="Period worker" onlyTimeReporters value={worker} onChange={setWorker} className="mb-2" /></FormField>
      <FormField label={`Allocated hours (blank = ${periodStart.slice(0, 7)} contract calendar)`}><input aria-label="Allocated hours" type="number" min="0" step="any" value={allocated} onChange={event => setAllocated(event.target.value)} className={inputCls + ' py-1.5 text-xs'} /><p className="mt-1 text-[10px] text-slate-500">Monthly overrides and {selectedContract?.contract_country || 'weekday'} holidays are applied automatically. Legacy fallback: {selectedContract?.default_period_hours ?? 0} hours.</p></FormField>
      {duplicate && <div className="mb-2 rounded-lg bg-amber-50 p-2 text-[11px] text-amber-800">A report already exists (v{duplicate.next_version - 1}). <button type="button" className="font-bold underline" onClick={() => submit(true)}>Create new version v{duplicate.next_version}</button></div>}
      {error && <ErrorState message={error} />}
    </Modal>
  );
}

function LinkModal({ reportId, onClose, onLinked }: { reportId: string; onClose: () => void; onLinked: () => void }) {
  const [programs, setPrograms] = useState<any[]>([]);
  const [contracts, setContracts] = useState<any[]>([]);
  const [programId, setProgramId] = useState('');
  const [contractId, setContractId] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    api<any[]>('/programs').then(setPrograms).catch(reason => setError(errorText(reason)));
    api<any[]>('/contracts?status=active').then(setContracts).catch(reason => setError(errorText(reason)));
  }, []);
  return (
    <Modal title={`Link report ${reportId}`} onClose={onClose} footer={<><button type="button" onClick={onClose} className={secondaryCls}>Cancel</button><button type="button" onClick={async () => { try { await api('/timereport/' + reportId + '/link', 'POST', { program_id: programId, contract_id: contractId }); onLinked(); } catch (reason) { setError(errorText(reason)); } }} disabled={!programId || !contractId} className={primaryCls}>Link</button></>}>
      <FormField label="Program"><select value={programId} onChange={event => setProgramId(event.target.value)} className={inputCls + ' mb-2 py-1.5 text-xs'}><option value="">— program —</option>{programs.map(program => <option key={program.id} value={program.id}>{program.name}</option>)}</select></FormField>
      <FormField label="Contract"><select value={contractId} onChange={event => setContractId(event.target.value)} className={inputCls + ' py-1.5 text-xs'}><option value="">— contract —</option>{contracts.map(contract => <option key={contract.id} value={contract.id}>{contract.name}</option>)}</select></FormField>
      {error && <div className="mt-2"><ErrorState message={error} /></div>}
    </Modal>
  );
}

function ReportsOverview({ onOpen }: { onOpen: (id: string) => void }) {
  const [reports, setReports] = useState<any[] | null>(null);
  const [programs, setPrograms] = useState<any[]>([]);
  const [contracts, setContracts] = useState<any[]>([]);
  const [showNew, setShowNew] = useState(false);
  const [linkId, setLinkId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState({ q: '', program_id: '', contract_id: '', supplier_entity: '' });
  const load = useCallback(() => {
    const params = new URLSearchParams(Object.fromEntries(Object.entries(filters).filter(([, value]) => value)));
    api<any[]>('/timereports' + (params.toString() ? '?' + params : '')).then(setReports).catch(reason => setError(errorText(reason)));
  }, [filters]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    api<any[]>('/programs').then(setPrograms).catch(reason => setError(errorText(reason)));
    api<any[]>('/contracts?status=active').then(setContracts).catch(reason => setError(errorText(reason)));
  }, []);
  const suppliers = Array.from(new Set(contracts.map(contract => contract.supplier_entity).filter(Boolean)));
  const statusPill = (status: string) => status === 'approved' || status === 'paid' ? 'bg-emerald-100 text-emerald-700' : status === 'submitted' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600';
  return (
    <div className="min-w-0">
      <div className="mb-2 flex items-center gap-2"><h2 className="text-lg font-bold text-navy">Time Reports {reports && <span className="ml-1 rounded-full bg-navy/10 px-1.5 py-0.5 align-middle text-[10px] font-bold text-navy tabular">{reports.length}</span>}</h2><span className="flex-1" /><button type="button" onClick={() => setShowNew(true)} className={primaryCls}>+ New Period</button></div>
      {error && <div className="mb-2"><ErrorState message={error} /></div>}
      <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4"><input aria-label="Search time reports" value={filters.q} onChange={event => setFilters({ ...filters, q: event.target.value })} placeholder="Search period, ID, contract, program" className={inputCls + ' py-1.5 text-xs'} /><select aria-label="Supplier filter" value={filters.supplier_entity} onChange={event => setFilters({ ...filters, supplier_entity: event.target.value })} className={inputCls + ' py-1.5 text-xs'}><option value="">All suppliers</option>{suppliers.map(supplier => <option key={supplier}>{supplier}</option>)}</select><select aria-label="Program filter" value={filters.program_id} onChange={event => setFilters({ ...filters, program_id: event.target.value, contract_id: '' })} className={inputCls + ' py-1.5 text-xs'}><option value="">All Programs</option>{programs.map(program => <option key={program.id} value={program.id}>{program.name}</option>)}</select><select aria-label="Contract filter" value={filters.contract_id} onChange={event => setFilters({ ...filters, contract_id: event.target.value })} className={inputCls + ' py-1.5 text-xs'}><option value="">All Contracts</option>{contracts.filter(contract => !filters.program_id || (programs.find(program => program.id === filters.program_id)?.contract_ids || []).includes(contract.id)).map(contract => <option key={contract.id} value={contract.id}>{contract.name}</option>)}</select></div>
      {!reports && !error ? <LoadingState /> : reports?.length === 0 ? <EmptyState>No created time reports match these filters.</EmptyState> : <>
        <Card className="hidden min-w-0 overflow-hidden p-0 md:block"><div className="max-w-full overflow-x-auto"><table className="w-full min-w-[900px] text-xs"><thead><tr className="border-b border-slate-200 text-left text-[10px] uppercase text-slate-400">{['Period', 'Time Report ID', 'Status', 'Worker', 'Program', 'Contract Name / ID', 'Client / Hiring', 'Hours / Amount', ''].map(header => <th key={header} className="px-3 py-2">{header}</th>)}</tr></thead><tbody>{reports?.map(report => <tr key={report.id} role="link" tabIndex={0} onClick={() => onOpen(report.id)} onKeyDown={event => { if (event.key === 'Enter') onOpen(report.id); }} className="cursor-pointer border-b border-slate-100 hover:bg-slate-50"><td className="px-3 py-2 tabular">{report.period || report.period_start?.slice(0, 7)}</td><td className="px-3 py-2">{report.id}{report.version > 1 ? ` v${report.version}` : ''}</td><td className="px-3 py-2"><span className={cn('rounded-full px-2 py-0.5 text-[10px] font-semibold', statusPill(report.status))}>{report.status}</span>{report.needs_link === 1 && <span className="ml-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">Needs Link</span>}</td><td className="px-3 py-2">{report.worker_name || report.owner}</td><td className="px-3 py-2">{report.program_name || '—'}</td><td className="px-3 py-2">{report.contract_name || report.legacy_raw_label || '—'}<div className="text-[10px] text-slate-400">{report.supplier_contract_id || ''}</div></td><td className="px-3 py-2">{report.client_name || '—'}</td><td className="px-3 py-2 tabular">{fmtHm(report.reported_hours)} · {fmtMoney(report.reported_amount, report.currency)}</td><td className="px-3 py-2 text-right"><RowActionMenu label={`Actions for ${report.id}`} actions={[{ label: 'Open report', onClick: () => onOpen(report.id) }, ...(report.needs_link === 1 ? [{ label: 'Link program and contract', onClick: () => setLinkId(report.id) }] : [])]} /></td></tr>)}</tbody></table></div></Card>
        <div className="space-y-2 md:hidden">{reports?.map(report => <Card key={report.id} className="min-w-0 p-3"><button type="button" onClick={() => onOpen(report.id)} className="block w-full text-left"><div className="flex flex-wrap items-center gap-2"><span className="text-sm font-bold text-navy">{report.period || report.period_start?.slice(0, 7)}</span><span className={cn('rounded-full px-2 py-0.5 text-[10px] font-semibold', statusPill(report.status))}>{report.status}</span>{report.needs_link === 1 && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">Needs Link</span>}</div><div className="mt-1 text-[11px] text-slate-500">{report.id}{report.version > 1 ? ` v${report.version}` : ''} · {report.worker_name || report.owner}</div><div className="mt-0.5 break-words text-[11px]">{report.program_name || '—'} · {report.contract_name || '—'}</div><div className="text-[11px] text-slate-500">Client: {report.client_name || '—'} · {fmtHm(report.reported_hours)} · {fmtMoney(report.reported_amount, report.currency)}</div></button><div className="mt-1 flex justify-end"><RowActionMenu label={`Actions for ${report.id}`} actions={[{ label: 'Open report', onClick: () => onOpen(report.id) }, ...(report.needs_link === 1 ? [{ label: 'Link program and contract', onClick: () => setLinkId(report.id) }] : [])]} /></div></Card>)}</div>
      </>}
      {showNew && <NewPeriodModal onClose={() => setShowNew(false)} onCreated={id => { setShowNew(false); load(); onOpen(id); }} />}
      {linkId && <LinkModal reportId={linkId} onClose={() => setLinkId(null)} onLinked={() => { setLinkId(null); load(); }} />}
    </div>
  );
}

function ReportDetail({ reportId, onBack, initialTab, initialWeek }: { reportId: string; onBack: () => void; initialTab?: string; initialWeek?: string }) {
  const [detail, setDetail] = useState<any>(null);
  const [tab, setTab] = useState(initialTab || 'Overview');
  const [error, setError] = useState('');
  const load = useCallback(() => api<any>('/timereport/' + reportId + '/detail').then(setDetail).catch(reason => setError(errorText(reason))), [reportId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!detail?.report) return;
    const report = detail.report;
    publishBreadcrumb({
      items: [{ label: 'Time Reporting', view: 'time', onClick: onBack }, { label: `${report.period || report.period_start?.slice(0, 7)} · ${report.id}` }],
      backLabel: 'Time Reports',
      onBack,
    });
  }, [detail, onBack]);
  if (!detail) return error ? <ErrorState message={error} /> : <LoadingState label="Loading report…" />;
  if (detail.error) return <EmptyState>Report not found.</EmptyState>;
  const report = detail.report;
  return (
    <div className="min-w-0">
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-slate-500"><span>{report.period_start} → {report.period_end}</span><span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold', report.status === 'approved' ? 'bg-emerald-100 text-emerald-700' : report.status === 'submitted' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600')}>{report.status}</span><span>{report.id} · Version {report.version || 1} · {report.worker_name || report.owner}</span>{detail.program && <span className="rounded-full bg-navy/10 px-2 py-0.5 text-[10px] font-bold text-navy">{detail.program.name}</span>}{detail.contract && <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-700">{detail.contract.name} ({detail.contract.supplier_contract_id || detail.contract.id})</span>}</div>
      <div className="mb-3 flex flex-wrap gap-1">{['Overview', 'Time Entries', 'History'].map(item => <button type="button" key={item} aria-pressed={tab === item} onClick={() => setTab(item)} className={cn('rounded-lg border px-3 py-1.5 text-xs font-semibold', tab === item ? 'border-slate-300 bg-white text-navy' : 'border-transparent text-slate-500 hover:text-slate-700')}>{item}</button>)}</div>
      {tab === 'Overview' && <PeriodOverview detail={detail} onChanged={load} />}
      {tab === 'Time Entries' && <TimeEntries detail={detail} initialWeek={initialWeek} onChanged={load} />}
      {tab === 'History' && <HistoryTab detail={detail} />}
    </div>
  );
}

function DurationCell({ value, disabled, label, onSave }: { value: number; disabled: boolean; label: string; onSave: (hours: number) => Promise<void> }) {
  const [text, setText] = useState(value ? fmtHm(value) : '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => { setText(value ? fmtHm(value) : ''); setError(''); }, [value]);
  const save = async () => {
    const parsed = parseDurationHours(text);
    if (parsed === null || parsed < 0 || parsed > 24) {
      setError('Use hours like 1.5 or 1h 30m (max 24h)');
      return;
    }
    if (Math.abs(parsed - value) < 0.001) {
      setText(parsed ? fmtHm(parsed) : '');
      return;
    }
    setSaving(true);
    setError('');
    try { await onSave(parsed); } catch (reason) { setError(errorText(reason)); } finally { setSaving(false); }
  };
  return <div className="flex flex-col items-center"><input aria-label={label} value={text} inputMode="decimal" placeholder="0h 0m" disabled={disabled || saving} onChange={event => setText(event.target.value)} onBlur={save} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); } if (event.key === 'Escape') { setText(value ? fmtHm(value) : ''); setError(''); event.currentTarget.blur(); } }} className="w-20 rounded-lg border border-transparent bg-transparent px-1 py-1 text-center tabular outline-none hover:border-slate-300 focus:border-blue-400 focus:bg-white disabled:opacity-60" />{saving && <span className="text-[8px] text-slate-500">Saving…</span>}{error && <span role="alert" className="max-w-28 text-[8px] leading-tight text-rose-600">{error}</span>}</div>;
}

function TimeEntries({ detail, onChanged, initialWeek }: { detail: any; onChanged: () => void; initialWeek?: string }) {
  const report = detail.report;
  const [weekDate, setWeekDate] = useState(initialWeek || report.period_start);
  const [newRow, setNewRow] = useState('');
  const locked = report.status !== 'draft';
  const todayIso = new Date().toISOString().slice(0, 10);
  const days = useMemo(() => {
    const start = new Date((weekDate || report.period_start) + 'T12:00:00');
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    return Array.from({ length: 7 }, (_, index) => { const day = new Date(start); day.setDate(start.getDate() + index); return day.toISOString().slice(0, 10); });
  }, [weekDate, report.period_start]);
  const entries = detail.entries || [];
  const cell = (projectId: string, day: string) => entries.filter((entry: any) => entry.project_id === projectId && entry.day === day).reduce((sum: number, entry: any) => sum + entry.hours, 0);
  const rowIds = Array.from(new Set([...entries.map((entry: any) => entry.project_id).filter(Boolean), ...(newRow ? [newRow] : [])]));
  const saveCell = async (projectId: string, day: string, hours: number) => {
    if (locked || day < report.period_start || day > report.period_end) throw new Error('This day is outside the draft reporting period');
    if (!Number.isFinite(hours) || hours < 0 || hours > 24) throw new Error('Hours must be between 0 and 24');
    await api('/timereport/set-cell', 'POST', { owner: report.owner, hours, project_id: projectId, day, note: '', time_report_id: report.id });
    onChanged();
  };
  const shift = (amount: number) => { const date = new Date(weekDate + 'T12:00:00'); date.setDate(date.getDate() + amount); setWeekDate(date.toISOString().slice(0, 10)); };
  const dayTotals = days.map(day => entries.filter((entry: any) => entry.day === day).reduce((sum: number, entry: any) => sum + entry.hours, 0));
  return (
    <div className="min-w-0">
      <div className="mb-2 flex flex-wrap items-center gap-2"><select aria-label="Add project row" value={newRow} onChange={event => setNewRow(event.target.value)} disabled={locked} className={cn(inputCls, 'w-auto max-w-full py-1 text-xs')}><option value="">+ Add project row…</option>{(detail.mapped_projects || []).map((project: any) => <option key={project.id} value={project.id}>{project.id} · {project.name}</option>)}</select>{(!detail.mapped_projects || detail.mapped_projects.length === 0) && <span className="text-[11px] text-amber-700">No projects mapped to this program. Use Settings → Mapping.</span>}<span className="flex-1" /><button type="button" onClick={() => setWeekDate(todayIso)} className={secondaryCls}>Current week</button><button type="button" aria-label="Previous week" onClick={() => shift(-7)} className={secondaryCls}>←</button><span className="text-xs font-semibold tabular text-navy">{days[0]} – {days[6]}</span><button type="button" aria-label="Next week" onClick={() => shift(7)} className={secondaryCls}>→</button></div>
      <p className="mb-2 text-[11px] text-slate-500">Edit a cell and press Enter or leave the field to save. Accepts 1.5, 1h 30m, or 90m. Blank clears the cell after validation.</p>
      {rowIds.length === 0 ? <EmptyState>No project rows yet. Choose Add project row to begin.</EmptyState> : <Card className="min-w-0 overflow-hidden p-0"><div className="max-w-full overflow-x-auto"><table className="w-full min-w-[900px] border-collapse text-xs"><thead><tr className="border-b border-slate-200 text-left text-[10px] uppercase text-slate-400"><th className="px-4 py-2">Project / Category</th>{days.map(day => <th key={day} className={cn('px-2 py-2 text-center tabular', day === todayIso && 'font-bold text-navy')}>{new Date(day + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short' })} {day.slice(8)}</th>)}<th className="px-4 py-2 text-right">Total</th></tr></thead><tbody>{rowIds.map(projectId => <tr key={projectId} className="border-b border-slate-100"><td className="px-4 py-2"><div className="font-bold text-navy">{(detail.mapped_projects || []).find((project: any) => project.id === projectId)?.name || projectId}</div><div className="text-[10px] text-slate-400">Normal Hours</div></td>{days.map(day => { const outside = day < report.period_start || day > report.period_end; return <td key={day} className={cn('px-1 py-1 text-center', day === todayIso && 'bg-emerald-50')}><DurationCell label={`${projectId} hours for ${day}`} value={cell(projectId, day)} disabled={locked || outside} onSave={hours => saveCell(projectId, day, hours)} /></td>; })}<td className="px-4 py-2 text-right font-bold tabular text-navy">{fmtHm(days.reduce((sum, day) => sum + cell(projectId, day), 0))}</td></tr>)}<tr className="bg-slate-50 font-bold text-navy"><td className="px-4 py-2">Summary</td>{dayTotals.map((hours, index) => <td key={days[index]} className="px-1 py-2 text-center tabular">{fmtHm(hours)}</td>)}<td className="px-4 py-2 text-right tabular">{fmtHm(dayTotals.reduce((sum, hours) => sum + hours, 0))}</td></tr></tbody></table></div></Card>}
    </div>
  );
}

function HistoryTab({ detail }: { detail: any }) {
  const history = detail.history || [];
  return (
    <Card className="min-w-0 overflow-hidden p-0"><div className="border-b border-slate-200 px-4 py-2 text-sm font-bold text-navy">History</div>{history.length === 0 ? <EmptyState>No activity logged yet.</EmptyState> : <div className="max-w-full overflow-x-auto"><table className="w-full min-w-[760px] text-xs"><thead><tr className="border-b border-slate-200 text-left text-[10px] uppercase text-slate-400">{['When', 'Action', 'Item / Field', 'From', 'To', 'By'].map(header => <th key={header} className="px-3 py-2">{header}</th>)}</tr></thead><tbody>{history.map((item: any) => <tr key={item.id} className="border-b border-slate-100"><td className="whitespace-nowrap px-3 py-2 tabular text-slate-500">{item.at ? new Date(item.at.replace(' ', 'T') + 'Z').toLocaleString('sv-SE') : '—'}</td><td className="px-3 py-2"><span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">{item.action || item.event_type || 'Updated'}</span></td><td className="px-3 py-2">{item.field || item.summary || '—'}</td><td className="px-3 py-2 text-slate-400">{item.old_status || '—'}</td><td className="px-3 py-2 font-bold text-navy">{item.new_status || '—'}</td><td className="px-3 py-2">{item.changed_by || '—'}</td></tr>)}</tbody></table></div>}</Card>
  );
}

export default function TimeView() {
  const [reportId, setReportId] = useState<string | null>(null);
  const [view, setView] = useState<'gantt' | 'list'>('gantt');
  const [initial, setInitial] = useState<{ tab?: string; week?: string }>({});
  const [newPrefill, setNewPrefill] = useState<{ year: number; month: number; week?: string } | null>(null);
  useEffect(() => { if (!reportId) publishBreadcrumb(null); }, [reportId]);
  if (reportId) return <ReportDetail reportId={reportId} initialTab={initial.tab} initialWeek={initial.week} onBack={() => { setReportId(null); setInitial({}); }} />;
  return (
    <div className="min-w-0">
      <div className="mb-3 flex gap-1">{[['gantt', 'Monthly Gantt'], ['list', 'Periods List']].map(([value, label]) => <button type="button" key={value} aria-pressed={view === value} onClick={() => setView(value as 'gantt' | 'list')} className={cn('rounded-full border px-3 py-1.5 text-xs font-semibold', view === value ? 'border-navy bg-navy text-white' : 'border-slate-200 text-slate-600')}>{label}</button>)}</div>
      {view === 'gantt' && <GanttOverview onOpenPeriod={(id, tab, week) => { setInitial({ tab, week }); setReportId(id); }} onNewPeriod={(year, month, week) => setNewPrefill({ year, month, week })} />}
      {view === 'list' && <ReportsOverview onOpen={id => setReportId(id)} />}
      {newPrefill && <NewPeriodModal prefill={newPrefill} onClose={() => setNewPrefill(null)} onCreated={id => { setNewPrefill(null); setInitial({ tab: 'Time Entries', week: newPrefill.week }); setReportId(id); }} />}
    </div>
  );
}
