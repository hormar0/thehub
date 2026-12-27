import { useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '../../lib/api';
import { Card, inputCls } from '../ui';
import { cn } from '../../utils';
import PeriodOverview from './PeriodOverview';
import GanttOverview from './GanttOverview';

const fmtHm = (h: number) => { const m = Math.round((h || 0) * 60); return `${Math.floor(m / 60)}h${m % 60 ? ' ' + (m % 60) + 'm' : ' 0m'}`; };
const fmtMoney = (n: number, cur = 'SEK') => `${(n || 0).toLocaleString('sv-SE', { maximumFractionDigits: 0 })} ${cur}`;

function NewPeriodModal({ onClose, onCreated, prefill }: { onClose: () => void; onCreated: (id: string) => void; prefill?: { year: number; month: number; week?: string } }) {
  const now = new Date();
  const [programs, setPrograms] = useState<any[]>([]);
  const [contracts, setContracts] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [programId, setProgramId] = useState('');
  const [contractId, setContractId] = useState('');
  const [year, setYear] = useState(prefill?.year ?? now.getFullYear());
  const [month, setMonth] = useState(prefill?.month ?? now.getMonth() + 1);
  const [worker, setWorker] = useState('');
  const [alloc, setAlloc] = useState('');
  const [err, setErr] = useState('');
  const [dup, setDup] = useState<any>(null);
  useEffect(() => {
    api<any[]>('/programs').then(ps => setPrograms((ps || []).filter(p => p.status !== 'archived'))).catch(() => {});
    api<any[]>('/contracts?status=active').then(cs => setContracts(cs || [])).catch(() => {});
    api<any[]>('/users').then(u => setUsers(u || [])).catch(() => {});
  }, []);
  const linked = useMemo(() => contracts.filter(c => (programs.find(p => p.id === programId)?.contract_ids || []).includes(c.id)), [contracts, programs, programId]);
  const daysInMonth = new Date(year, month, 0).getDate();
  const ps = `${year}-${String(month).padStart(2, '0')}-01`;
  const pe = `${year}-${String(month).padStart(2, '0')}-${daysInMonth}`;
  const period = ps.slice(0, 7);
  const selContract = contracts.find(c => c.id === contractId);
  const submit = async (newVersion = false) => {
    setErr(''); setDup(null);
    try {
      const r = await api<any>('/timereports/add', 'POST', { program_id: programId, contract_id: contractId, period, period_start: ps, period_end: pe, worker_name: worker || undefined, allocated_hours: alloc ? parseFloat(alloc) : undefined, create_new_version: newVersion });
      onCreated(r.id);
    } catch (e: any) {
      if (e instanceof ApiError && e.data?.id) setDup(e.data); else setErr((e instanceof ApiError && e.data?.error) || String(e));
    }
  };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl" onClick={e => e.stopPropagation()}>
        <div className="mb-3 text-sm font-bold text-navy">+ New Period</div>
        {programs.length === 0 && <div className="mb-2 rounded bg-amber-50 p-2 text-[11px] text-amber-800">No programs yet — create one in Settings first.</div>}
        <label className="text-[11px] font-semibold text-slate-500">Program *</label>
        <select value={programId} onChange={e => { setProgramId(e.target.value); setContractId(''); }} className={cn(inputCls, 'mb-2 w-full py-1.5 text-xs')}>
          <option value="">— choose program —</option>
          {programs.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <label className="text-[11px] font-semibold text-slate-500">Contract * (linked to program)</label>
        <select value={contractId} onChange={e => { setContractId(e.target.value); const c = contracts.find(x => x.id === e.target.value); if (c?.program_ids?.length === 1) setProgramId(c.program_ids[0]); }} className={cn(inputCls, 'mb-2 w-full py-1.5 text-xs')}>
          <option value="">— choose contract —</option>
          {(programId ? linked : contracts).map(c => <option key={c.id} value={c.id}>{c.name} ({c.supplier_contract_id || c.id})</option>)}
        </select>
        <div className="grid grid-cols-2 gap-2">
          <div><label className="text-[11px] font-semibold text-slate-500">Month</label>
            <select value={month} onChange={e => setMonth(+e.target.value)} className={cn(inputCls, 'mb-2 w-full py-1.5 text-xs')}>
              {Array.from({ length: 12 }, (_, i) => <option key={i + 1} value={i + 1}>{new Date(2000, i).toLocaleDateString('en-GB', { month: 'long' })}</option>)}
            </select></div>
          <div><label className="text-[11px] font-semibold text-slate-500">Year</label>
            <select value={year} onChange={e => setYear(+e.target.value)} className={cn(inputCls, 'mb-2 w-full py-1.5 text-xs')}>
              {[now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1].map(y => <option key={y}>{y}</option>)}
            </select></div>
        </div>
        <div className="mb-2 rounded bg-slate-50 px-2 py-1 text-[11px] tabular text-slate-500">Period: {ps} → {pe}</div>
        <label className="text-[11px] font-semibold text-slate-500">Worker</label>
        <select value={worker} onChange={e => setWorker(e.target.value)} className={cn(inputCls, 'mb-2 w-full py-1.5 text-xs')}>
          <option value="">{selContract?.worker_name || '— session user —'}</option>
          {(users.length ? users : [{ username: selContract?.worker_name || '' }]).map(u => <option key={u.username} value={u.username}>{u.name || u.username} ({u.username})</option>)}
        </select>
        <label className="text-[11px] font-semibold text-slate-500">Allocated hours (default {selContract?.default_period_hours ?? '—'})</label>
        <input type="number" step="any" value={alloc} onChange={e => setAlloc(e.target.value)} className={cn(inputCls, 'mb-2 w-full py-1.5 text-xs')} />
        {dup && <div className="mb-2 rounded bg-amber-50 p-2 text-[11px] text-amber-800">A report already exists (v{dup.next_version - 1}). <button className="font-bold underline" onClick={() => submit(true)}>Create new version v{dup.next_version}</button></div>}
        {err && <div className="mb-2 text-[11px] font-semibold text-rose-600">{err}</div>}
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">Cancel</button>
          <button onClick={() => submit(false)} disabled={!programId || !contractId} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40">Create period</button>
        </div>
      </div>
    </div>
  );
}

function LinkModal({ rid, onClose, onLinked }: { rid: string; onClose: () => void; onLinked: () => void }) {
  const [programs, setPrograms] = useState<any[]>([]);
  const [contracts, setContracts] = useState<any[]>([]);
  const [programId, setProgramId] = useState('');
  const [contractId, setContractId] = useState('');
  useEffect(() => {
    api<any[]>('/programs').then(setPrograms).catch(() => {});
    api<any[]>('/contracts?status=active').then(setContracts).catch(() => {});
  }, []);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl" onClick={e => e.stopPropagation()}>
        <div className="mb-3 text-sm font-bold text-navy">Link report {rid}</div>
        <select value={programId} onChange={e => setProgramId(e.target.value)} className={cn(inputCls, 'mb-2 w-full py-1.5 text-xs')}>
          <option value="">— program —</option>{programs.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select value={contractId} onChange={e => setContractId(e.target.value)} className={cn(inputCls, 'mb-3 w-full py-1.5 text-xs')}>
          <option value="">— contract —</option>{contracts.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">Cancel</button>
          <button onClick={async () => { await api('/timereport/' + rid + '/link', 'POST', { program_id: programId, contract_id: contractId }); onLinked(); }} disabled={!programId || !contractId} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40">Link</button>
        </div>
      </div>
    </div>
  );
}

function ReportsOverview({ onOpen }: { onOpen: (id: string) => void }) {
  const [reps, setReps] = useState<any[] | null>(null);
  const [programs, setPrograms] = useState<any[]>([]);
  const [contracts, setContracts] = useState<any[]>([]);
  const [showNew, setShowNew] = useState(false);
  const [linkId, setLinkId] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [fProg, setFProg] = useState('');
  const [fContr, setFContr] = useState('');
  const [fSup, setFSup] = useState('');
  const load = () => {
    const p = new URLSearchParams();
    if (q) p.set('q', q); if (fProg) p.set('program_id', fProg); if (fContr) p.set('contract_id', fContr); if (fSup) p.set('supplier_entity', fSup);
    api<any[]>('/timereports' + (p.toString() ? '?' + p : '')).then(setReps).catch(() => {});
  };
  useEffect(() => { load(); api<any[]>('/programs').then(setPrograms).catch(() => {}); api<any[]>('/contracts?status=active').then(setContracts).catch(() => {}); }, []);
  useEffect(load, [q, fProg, fContr, fSup]);
  const suppliers = Array.from(new Set(contracts.map(c => c.supplier_entity).filter(Boolean)));
  const statusPill = (s: string) => s === 'approved' ? 'bg-emerald-100 text-emerald-700' : s === 'submitted' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600';
  return (
    <div>
      <div className="mb-2 flex items-center">
        <h2 className="text-lg font-bold text-navy">Time Reports {reps && reps.length > 0 && <span className="ml-1 rounded-full bg-navy/10 px-1.5 py-0.5 align-middle text-[10px] font-bold text-navy tabular">{reps.length}</span>}</h2>
        <span className="flex-1" />
        <button onClick={() => setShowNew(true)} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white">+ New Period</button>
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search by period, report ID, contract, or program" className={cn(inputCls, 'w-full py-1.5 text-xs sm:w-64')} />
        <select value={fSup} onChange={e => setFSup(e.target.value)} className={cn(inputCls, 'w-auto py-1.5 text-xs')}><option value="">All suppliers</option>{suppliers.map(s => <option key={s}>{s}</option>)}</select>
        <select value={fProg} onChange={e => { setFProg(e.target.value); setFContr(''); }} className={cn(inputCls, 'w-auto py-1.5 text-xs')}><option value="">All Programs</option>{programs.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        <select value={fContr} onChange={e => setFContr(e.target.value)} className={cn(inputCls, 'w-auto py-1.5 text-xs')}><option value="">All Contracts</option>{contracts.filter(c => !fProg || (programs.find(p => p.id === fProg)?.contract_ids || []).includes(c.id)).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <select className={cn(inputCls, 'w-auto py-1.5 text-xs')}><option>Created: newest</option></select>
        {(q || fProg || fContr || fSup) && <button onClick={() => { setQ(''); setFProg(''); setFContr(''); setFSup(''); }} className="text-[11px] font-semibold text-blue-600 hover:underline">Clear all</button>}
      </div>
      {contracts.length === 0 && <div className="mb-3 rounded-lg bg-amber-50 p-2 text-xs text-amber-800">No contracts yet — <a className="font-bold underline" onClick={() => window.dispatchEvent(new CustomEvent('hub:goto', { detail: 'settings' }))}>open Settings</a> to create one.</div>}
      {/* desktop table */}
      <Card className="hidden overflow-x-auto p-0 md:block">
        <table className="w-full min-w-[900px] text-xs">
          <thead><tr className="border-b border-slate-200 text-left text-[10px] uppercase text-slate-400">
            {['Period', 'Time Report ID', 'Status', 'Worker', 'Program', 'Contract Name / ID', 'Client / Hiring', 'Hours / Amount', ''].map(h => <th key={h} className="px-3 py-2">{h}</th>)}
          </tr></thead>
          <tbody>
            {(reps || []).map(r => (
              <tr key={r.id} onClick={() => onOpen(r.id)} className="cursor-pointer border-b border-slate-100 hover:bg-slate-50">
                <td className="px-3 py-2 tabular">{r.period || r.period_start?.slice(0, 7)}</td>
                <td className="px-3 py-2">{r.id}{r.version > 1 ? ` v${r.version}` : ''}</td>
                <td className="px-3 py-2"><span className={cn('rounded-full px-2 py-0.5 text-[10px] font-semibold', statusPill(r.status))}>{r.status}</span>{r.needs_link === 1 && <span className="ml-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">Needs Link</span>}</td>
                <td className="px-3 py-2">{r.worker_name || r.owner}</td>
                <td className="px-3 py-2">{r.program_name || '—'}</td>
                <td className="px-3 py-2">{r.contract_name || r.legacy_raw_label || '—'}<div className="text-[10px] text-slate-400">{r.supplier_contract_id || ''}</div></td>
                <td className="px-3 py-2">{r.client_name || '—'}</td>
                <td className="px-3 py-2 tabular">{fmtHm(r.reported_hours)} • {fmtMoney(r.reported_amount, r.currency)}</td>
                <td className="px-3 py-2 text-right">{r.needs_link === 1
                  ? <button onClick={(e) => { e.stopPropagation(); setLinkId(r.id); }} className="rounded border border-amber-400 px-1.5 py-0.5 text-[10px] font-bold text-amber-700">Link Now</button>
                  : <span className="text-[10px] font-semibold text-blue-600">Open →</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {reps && reps.length === 0 && <div className="p-4 text-center text-xs text-slate-400">{q || fProg || fContr || fSup ? 'No reports match the filters. ' : 'No time reports yet. '}<button className="font-semibold text-blue-600 underline" onClick={() => { setQ(''); setFProg(''); setFContr(''); setFSup(''); }}>Clear filters</button></div>}
      </Card>
      {/* mobile cards */}
      <div className="space-y-2 md:hidden">
        {(reps || []).map(r => (
          <Card key={r.id} className="cursor-pointer p-3" >
            <div onClick={() => onOpen(r.id)}>
              <div className="flex items-center gap-2"><span className="text-sm font-bold text-navy">{r.period || r.period_start?.slice(0, 7)}</span>
                <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-semibold', statusPill(r.status))}>{r.status}</span>
                {r.needs_link === 1 && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">Needs Link</span>}</div>
              <div className="mt-1 text-[11px] text-slate-500">{r.id}{r.version > 1 ? ` v${r.version}` : ''} • {r.worker_name || r.owner}</div>
              <div className="mt-0.5 text-[11px]">{r.program_name || '—'} • {r.contract_name || '—'}</div>
              <div className="text-[11px] text-slate-500">Client: {r.client_name || '—'} • {fmtHm(r.reported_hours)} • {fmtMoney(r.reported_amount, r.currency)}</div>
            </div>
            {r.needs_link === 1 && <button onClick={() => setLinkId(r.id)} className="mt-2 rounded border border-amber-400 px-2 py-1 text-[10px] font-bold text-amber-700">Link Now</button>}
          </Card>
        ))}
      </div>
      {showNew && <NewPeriodModal onClose={() => setShowNew(false)} onCreated={(id) => { setShowNew(false); load(); onOpen(id); }} />}
      {linkId && <LinkModal rid={linkId} onClose={() => setLinkId(null)} onLinked={() => { setLinkId(null); load(); }} />}
    </div>
  );
}

function ReportDetail({ rid, onBack, initialTab, initialWeek }: { rid: string; onBack: () => void; initialTab?: string; initialWeek?: string }) {
  const [detail, setDetail] = useState<any>(null);
  const [tab, setTab] = useState(initialTab || 'Overview');
  const load = () => api<any>('/timereport/' + rid + '/detail').then(setDetail).catch(() => {});
  useEffect(() => { load(); }, [rid]);
  if (!detail) return <div className="text-sm text-slate-400">Loading report…</div>;
  if (detail.error) return <div><button onClick={onBack} className="mb-2 text-sm font-semibold text-blue-600 hover:underline">← Back to Time Reports</button><Card className="p-6 text-sm text-slate-500">Report not found.</Card></div>;
  const rep = detail.report;
  return (
    <div>
      <h2 className="mb-1 text-lg font-bold text-navy"><button onClick={onBack} className="mr-2 text-sm font-semibold text-blue-600 hover:underline">← Back to Time Reports</button></h2>
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
        <span>📅 {rep.period_start} → {rep.period_end}</span>
        <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold', rep.status === 'approved' ? 'bg-emerald-100 text-emerald-700' : rep.status === 'submitted' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600')}>{rep.status}</span>
        <span>{rep.id} • Version {rep.version || 1} • {rep.worker_name || rep.owner}</span>
        {detail.program && <span className="rounded-full bg-navy/10 px-2 py-0.5 text-[10px] font-bold text-navy">{detail.program.name}</span>}
        {detail.contract && <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-700">{detail.contract.name} ({detail.contract.supplier_contract_id || detail.contract.id})</span>}
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {['Overview', 'Time Entries', 'History'].map(t2 => (
          <button key={t2} onClick={() => setTab(t2)} className={cn('rounded-t-lg border border-b-0 px-3 py-1.5 text-xs font-semibold', tab === t2 ? 'border-slate-300 bg-white text-navy' : 'border-transparent text-slate-400 hover:text-slate-600')}>{t2}</button>
        ))}
      </div>
      {tab === 'Overview' && <PeriodOverview detail={detail} onChanged={load} />}
      {tab === 'Time Entries' && <TimeEntries detail={detail} initialWeek={initialWeek} onChanged={load} />}
      {tab === 'History' && <HistoryTab detail={detail} />}
    </div>
  );
}

function TimeEntries({ detail, onChanged, initialWeek }: { detail: any; onChanged: () => void; initialWeek?: string }) {
  const rep = detail.report;
  const [weekDate, setWeekDate] = useState(initialWeek || rep.period_start);
  const [newRow, setNewRow] = useState('');
  const locked = rep.status !== 'draft';
  const days: string[] = [];
  const monday = new Date((weekDate || rep.period_start) + 'T12:00');
  for (let d = 0; d < 7; d++) { const x = new Date(monday); x.setDate(monday.getDate() + d); days.push(x.toISOString().slice(0, 10)); }
  const todayISO = new Date().toISOString().slice(0, 10);
  const entries = detail.entries || [];
  const cell = (pid: string, day: string) => entries.filter((e: any) => e.project_id === pid && e.day === day).reduce((s: number, e: any) => s + e.hours, 0);
  const rowIds = Array.from(new Set([...entries.map((e: any) => e.project_id), ...(newRow ? [newRow] : [])]));
  const saveCell = async (pid: string, day: string, raw: string) => {
    const v = parseFloat(raw.replace(',', '.'));
    for (const e of entries.filter((e: any) => e.project_id === pid && e.day === day)) await api('/timereport/delete', 'POST', { id: e.id }).catch(() => {});
    if (raw.trim() && !Number.isNaN(v) && v > 0) await api('/timereport/add', 'POST', { deliverable_id: '', owner: rep.owner, hours: v, week: days[0], project_id: pid, day, note: '', time_report_id: rep.id });
    onChanged();
  };
  const shift = (d: number) => { const x = new Date(weekDate + 'T12:00'); x.setDate(x.getDate() + d); setWeekDate(x.toISOString().slice(0, 10)); };
  const dayTot = days.map(d => entries.filter((e: any) => e.day === d).reduce((s: number, e: any) => s + e.hours, 0));
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <select value={newRow} onChange={e => setNewRow(e.target.value)} disabled={locked} className={cn(inputCls, 'w-auto py-1 text-xs')}>
          <option value="">+ Add project row…</option>
          {(detail.mapped_projects || []).map((p: any) => <option key={p.id} value={p.id}>{p.id} · {p.name}</option>)}
        </select>
        {(!detail.mapped_projects || detail.mapped_projects.length === 0) && <span className="text-[11px] text-amber-700">No projects mapped to this program — <a className="font-bold underline" onClick={() => window.dispatchEvent(new CustomEvent('hub:goto', { detail: 'settings' }))}>Settings → Mapping</a></span>}
        <span className="flex-1" />
        <button onClick={() => setWeekDate(rep.period_start)} className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600">Today</button>
        <button onClick={() => shift(-7)} className="rounded-md border border-slate-200 px-2 py-1 text-xs">←</button>
        <span className="text-xs font-semibold tabular text-navy">{days[0]} - {days[6]}</span>
        <button onClick={() => shift(7)} className="rounded-md border border-slate-200 px-2 py-1 text-xs">→</button>
      </div>
      <Card className="overflow-x-auto p-0">
        <table className="w-full min-w-[900px] border-collapse text-xs">
          <thead><tr className="border-b border-slate-200 text-left text-[10px] uppercase text-slate-400">
            <th className="px-4 py-2">Project / Category</th>
            {days.map(d => <th key={d} className={cn('px-2 py-2 text-center tabular', d === todayISO && 'font-bold text-navy')}>{new Date(d + 'T12:00').toLocaleDateString('en-GB', { weekday: 'short' })} {d.slice(8).padStart(2, '0')}</th>)}
            <th className="px-4 py-2 text-right">Total</th>
          </tr></thead>
          <tbody>
            {rowIds.map(pid => (
              <tr key={pid} className="border-b border-slate-100">
                <td className="px-4 py-2"><div className="font-bold text-navy">{(detail.mapped_projects || []).find((p: any) => p.id === pid)?.name || pid}</div><div className="text-[10px] text-slate-400">Normal Hours</div></td>
                {days.map(d => { const h = cell(pid, d); return (
                  <td key={d} className={cn('px-1 py-1 text-center', d === todayISO && 'bg-emerald-50')}>
                    <input key={pid + d + h} defaultValue={h ? fmtHm(h) : ''} inputMode="decimal" placeholder="0h 0m" disabled={locked}
                      onChange={(e: any) => saveCell(pid, d, e.target.value)} className="w-14 rounded border border-transparent bg-transparent text-center tabular outline-none hover:border-slate-300 focus:border-amber-400 focus:bg-amber-50" />
                  </td>); })}
                <td className="px-4 py-2 text-right font-bold tabular text-navy">{fmtHm(days.reduce((s: number, d: string) => s + cell(pid, d), 0))}</td>
              </tr>
            ))}
            <tr className="bg-slate-50 font-bold text-navy">
              <td className="px-4 py-2">Summary</td>
              {dayTot.map((h, i) => <td key={i} className="px-1 py-2 text-center tabular">{h ? fmtHm(h) : '0h 0m'}</td>)}
              <td className="px-4 py-2 text-right tabular">{fmtHm(dayTot.reduce((s: number, h: number) => s + h, 0))}</td>
            </tr>
          </tbody>
        </table>
      </Card>
    </div>
  );
}

function HistoryTab({ detail }: { detail: any }) {
  const history = detail.history || [];
  return (
    <Card className="overflow-x-auto p-0">
      <div className="border-b border-slate-200 px-4 py-2 text-sm font-bold text-navy">History</div>
      <table className="w-full min-w-[760px] text-xs">
        <thead><tr className="border-b border-slate-200 text-left text-[10px] uppercase text-slate-400">
          {['When', 'Action', 'Item / Field', 'From', 'To', 'By'].map(h => <th key={h} className="px-3 py-2">{h}</th>)}
        </tr></thead>
        <tbody>
          {history.map((h: any) => {
            const legacy = !h.action && !h.event_type;
            const action = h.action || h.event_type || (legacy ? (!h.old_status ? 'Created' : (h.old_status === h.new_status ? 'Saved' : 'Status changed')) : 'Updated');
            const field = h.field || h.summary || (legacy ? (h.old_status ? 'Status' : 'Report') : '—');
            const from = h.old_status || (legacy ? 'New report' : '') || '—';
            const to = h.new_status || '—';
            const when = h.at ? new Date(h.at.replace(' ', 'T') + 'Z').toLocaleString('sv-SE', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';
            return (
              <tr key={h.id} className="border-b border-slate-100">
                <td className="whitespace-nowrap px-3 py-2 tabular text-slate-500">{when}</td>
                <td className="px-3 py-2"><span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">{action}</span></td>
                <td className="px-3 py-2">{field}</td>
                <td className="px-3 py-2 text-slate-400">{from}</td>
                <td className="px-3 py-2 font-bold text-navy">{to}</td>
                <td className="px-3 py-2">{h.changed_by || '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {history.length === 0 && <div className="px-4 py-6 text-center text-xs text-slate-400">No activity logged yet.</div>}
    </Card>
  );
}

export default function TimeView() {
  const [reportId, setReportId] = useState<string | null>(null);
  const [view, setView] = useState<'gantt' | 'list'>('gantt');
  const [initial, setInitial] = useState<{ tab?: string; week?: string }>({});
  const [newPre, setNewPre] = useState<{ year: number; month: number; week?: string } | null>(null);
  if (reportId) return <ReportDetail rid={reportId} initialTab={initial.tab} initialWeek={initial.week} onBack={() => { setReportId(null); setInitial({}); }} />;
  return (
    <div>
      <div className="mb-3 flex gap-1">
        {[['gantt', 'Monthly Gantt'], ['list', 'Periods List']].map(([v, l]) => (
          <button key={v} onClick={() => setView(v as any)} className={cn('rounded-full border px-3 py-1.5 text-xs font-semibold', view === v ? 'border-navy bg-navy text-white' : 'border-slate-200 text-slate-600')}>{l}</button>
        ))}
      </div>
      {view === 'gantt' && <GanttOverview onOpenPeriod={(rid, tab, week) => { setInitial({ tab, week }); setReportId(rid); }} onNewPeriod={(y, m, week) => setNewPre({ year: y, month: m, week })} />}
      {view === 'list' && <ReportsOverview onOpen={(rid) => setReportId(rid)} />}
      {newPre && <NewPeriodModal prefill={newPre} onClose={() => setNewPre(null)} onCreated={(id) => { setNewPre(null); setInitial({ tab: 'Time Entries', week: newPre.week }); setReportId(id); }} />}
    </div>
  );
}
