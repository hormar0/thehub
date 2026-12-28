import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { Card, inputCls } from '../ui';
import { cn } from '../../utils';
import { Send, Plus } from 'lucide-react';
import InvoiceBasisModal from './InvoiceBasisModal';

const BAR_STYLE: Record<string, React.CSSProperties> = {
  paid: { background: 'linear-gradient(90deg,#0F766E 0%,#14B8A6 100%)', color: '#fff', boxShadow: '0 4px 12px -3px rgba(15,118,110,0.5)' },
  invoiced: { background: 'linear-gradient(90deg,#4F46E5 0%,#7C3AED 100%)', color: '#fff', boxShadow: '0 4px 12px -3px rgba(79,70,229,0.5)' },
  approved: { background: 'linear-gradient(90deg,#059669 0%,#10B981 100%)', color: '#fff', boxShadow: '0 4px 12px -3px rgba(5,150,105,0.5)' },
  submitted: { background: 'linear-gradient(90deg,#D97706 0%,#F59E0B 100%)', color: '#fff', boxShadow: '0 4px 12px -3px rgba(217,119,6,0.5)' },
  draft: { background: 'linear-gradient(90deg,#0284C7 0%,#38BDF8 100%)', color: '#fff', boxShadow: '0 4px 12px -3px rgba(2,132,199,0.5)' },
  empty: { background: 'rgba(226,236,249,0.55)', border: '1px dashed rgba(100,116,139,0.35)', color: '#475569' },
};
const STATUS_STYLE: Record<string, { bar: string; pill: string; label: string }> = {
  paid: { bar: 'linear-gradient(90deg,#0F766E,#14B8A6)', pill: 'bg-teal-100 text-teal-800', label: 'Paid ✓' },
  invoiced: { bar: 'linear-gradient(90deg,#4F46E5,#7C3AED)', pill: 'bg-indigo-100 text-indigo-800', label: 'Invoiced' },
  approved: { bar: 'linear-gradient(90deg,#059669,#10B981)', pill: 'bg-emerald-100 text-emerald-700', label: 'Approved' },
  submitted: { bar: 'linear-gradient(90deg,#D97706,#F59E0B)', pill: 'bg-amber-100 text-amber-800', label: 'Submitted' },
  draft: { bar: 'linear-gradient(90deg,#0284C7,#38BDF8)', pill: 'bg-sky-100 text-sky-700', label: 'Entered' },
  entered: { bar: 'linear-gradient(90deg,#0284C7,#38BDF8)', pill: 'bg-sky-100 text-sky-700', label: 'Entered' },
  empty: { bar: '', pill: 'bg-slate-100 text-slate-400', label: '—' },
};
function WeekGanttBar({ w, st, onClick }: { w: any; st: string; onClick: () => void }) {
  const style = BAR_STYLE[st] || BAR_STYLE.empty;
  return (
    <button onClick={onClick} title={`${w.week_start} → ${w.week_end} · ${w.logged_hours}h · ${w.expected_amount}`}
      className="relative flex h-[30px] w-full min-w-[118px] items-center justify-between overflow-hidden rounded-full px-2.5 text-left transition-all hover:-translate-y-[1px] hover:brightness-105"
      style={style}>
      {st !== 'empty' && <span className="absolute inset-y-0 left-0 rounded-full bg-white/25" style={{ width: Math.max(w.fill_pct, w.logged_hours > 0 ? 18 : 0) + '%' }} />}
      <span className="relative z-10 text-[10px] font-bold tabular">{w.iso_week} · {w.logged_hours}h</span>
    </button>
  );
}
const money = (n: any, cur: string) => n == null ? '—' : n.toLocaleString('sv-SE', { maximumFractionDigits: 0 }) + ' ' + cur;

export default function GanttOverview({ onOpenPeriod, onNewPeriod }: { onOpenPeriod: (rid: string, tab?: string, week?: string) => void; onNewPeriod: (year: number, month: number, week?: string) => void }) {
  const [d, setD] = useState<any>(null);
  const [year, setYear] = useState('all');
  const [programId, setProgramId] = useState('');
  const [contractId] = useState('');
  const [q, setQ] = useState('');
  const [statusF, setStatusF] = useState('');
  const [ibModal, setIbModal] = useState<string | null>(null); // report_id
  const [ibSendAll, setIbSendAll] = useState(false);
  const load = () => {
    const p = new URLSearchParams(); if (year !== 'all') p.set('year', year);
    if (programId) p.set('program_id', programId);
    if (contractId) p.set('contract_id', contractId);
    if (q) p.set('q', q);
    if (statusF) p.set('status', statusF);
    api<any>('/timereports/overview-gantt?' + p.toString()).then(setD).catch(() => {});
  };
  useEffect(load, [year, programId, contractId, q, statusF]);
  if (!d) return <div className="text-sm text-slate-400">Loading overview…</div>;
  const k = d.kpis, cur = d.active_contract?.currency || 'SEK';
  const ac = d.active_contract || {};
  const periods = d.periods || d.months || [];
  const programs: string[] = Array.from(new Set(periods.filter((m: any) => m.program_name).map((m: any) => m.program_name)));
  return (
    <div className="space-y-4">
      {/* header */}
      <div className="flex flex-wrap items-center gap-2">
        <div>
          <div className="text-[10px] uppercase tracking-wide text-slate-400">The Hub › Time Reporting Overview</div>
          <h2 className="text-lg font-bold text-navy">Time Reporting Overview</h2>
          <div className="text-[11px] text-slate-500">{d.totals.total_hours}h · {d.totals.week_count} weeks · {d.totals.period_count} periods</div>
        </div>
        <span className="flex-1" />
        <select value={year} onChange={e => setYear(e.target.value)} className={cn(inputCls, 'w-auto py-1.5 text-xs')}><option value="all">All Years</option>{d.available_years.map((y: string) => <option key={y}>{y}</option>)}</select>
        <select value={programId} onChange={e => setProgramId(e.target.value)} className={cn(inputCls, 'w-auto py-1.5 text-xs')}><option value="">All Programs</option>{programs.map((p) => <option key={p}>{p}</option>)}</select>
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search…" className={cn(inputCls, 'w-36 py-1.5 text-xs')} />
        <button onClick={() => setIbSendAll(true)} className="flex items-center gap-1 rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white"><Send size={13} /> Send Invoice Basis</button>
        <button onClick={() => onNewPeriod(new Date().getFullYear(), new Date().getMonth() + 1)} className="flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600"><Plus size={13} /> New Period</button>
      </div>
      {/* contract strip */}
      <Card className="p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <div className="text-base font-extrabold text-navy">{ac.customer_name || 'All Customers'}</div>
            <div className="text-[11px] text-slate-500">{ac.contract_role || '—'}</div>
            <span className="mt-1 inline-block rounded-full bg-navy/10 px-2 py-0.5 text-[10px] font-bold text-navy">{ac.supplier_contract_id || ac.id || ''} · {ac.default_hourly_rate ?? '—'} {cur}/h</span>
          </div>
          <span className="flex-1" />
          {/* KPI grid */}
          <div className="mt-3 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          {[['Contract Amount', money(k.contract_amount, cur), `${k.contract_hours}h`], ['Expected Total', money(k.expected_total_amount, cur), `${k.expected_total_hours}h`], ['Remaining', money(k.remaining_amount, cur), `${k.remaining_hours}h left`], [`This month (${k.current_month_label})`, money(k.current_month_amount, cur), `${k.current_month_hours}h`]].map(([l, v, s]: any) => (
            <div key={l} className="glass-recess rounded-xl px-3 py-2">
              <div className="text-[9px] font-bold uppercase text-slate-400">{l}</div>
              <div className="text-sm font-extrabold tabular text-navy">{v}</div>
              <div className="text-[10px] text-slate-400">{s}</div>
            </div>
          ))}
          </div>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200/60">
          <div className={cn('h-2 rounded-full transition-all', k.over_budget ? 'bg-rose-500' : 'bg-blue-500')} style={{ width: k.consumed_pct + '%' }} />
        </div>
      </Card>
      {/* status legend */}
      <div className="flex flex-wrap gap-2">
        {Object.entries(d.status_totals).map(([st, v]: any) => (
          <button key={st} onClick={() => setStatusF(statusF === st ? '' : st)} className={cn('glass-panel flex items-center rounded-full px-3 py-1.5 text-[11px] font-semibold', statusF === st && 'ring-2 ring-blue-400')}>
            <span className={cn('mr-1.5 inline-block h-2 w-2 rounded-full', STATUS_STYLE[st]?.pill)} /> {STATUS_STYLE[st]?.label || st} · {v.hours}h
          </button>
        ))}
      </div>
      {/* gantt grid */}
      <Card className="hidden overflow-x-auto p-0 md:block">
        <table className="w-full min-w-[980px] text-xs">
          <thead><tr className="border-b border-slate-200 text-left text-[10px] uppercase text-slate-400">
            {['Month', 'Logged', 'Expected', 'Week 1', 'Week 2', 'Week 3', 'Week 4', 'Week 5', 'Status', 'Invoice Basis'].map(h => <th key={h} className="px-2 py-2">{h}</th>)}
          </tr></thead>
          <tbody>
            {periods.length === 0 && (<Card className="p-8 text-center"><div className="text-sm font-semibold text-slate-500">No time reporting periods created yet</div><button onClick={() => onNewPeriod(new Date().getFullYear(), new Date().getMonth() + 1)} className="btn-glass-primary mt-3 px-4 py-2 text-xs font-bold">+ New Period</button></Card>)}
            {periods.map((m: any) => {
              const st = STATUS_STYLE[m.status] || STATUS_STYLE.empty;
              return (
                <tr key={m.period} className="border-b border-slate-100">
                  <td className="sticky left-0 z-10 cursor-pointer bg-white/70 px-2 py-2 font-bold text-navy backdrop-blur hover:underline" onClick={() => m.report_id ? onOpenPeriod(m.report_id, 'Overview') : onNewPeriod(+m.period.slice(0, 4), +m.period.slice(5)))}>{m.label}</td>
                  <td className="px-2 py-2 tabular">{m.logged_hours}h</td>
                  <td className="px-2 py-2 tabular">{money(m.expected_amount, cur)}</td>
                  {[0, 1, 2, 3, 4].map(i => {
                    const w = m.weeks[i];
                    if (!w) return <td key={i} />;
                    return (
                      <td key={i} className="px-1 py-1.5">
                        <WeekGanttBar w={w} st={m.status === 'empty' ? 'empty' : m.status} onClick={() => m.report_id ? onOpenPeriod(m.report_id, 'Time Entries', w.week_start) : onNewPeriod(+m.period.slice(0, 4), +m.period.slice(5)), w.week_start)} />
                      </td>
                    );
                  })}
                  <td className="px-2 py-2"><span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold', st.pill)}>{st.label}</span></td>
                  <td className="px-2 py-2">{m.invoice_basis_state === 'sent' ? <button onClick={() => setIbModal(m.report_id)} className="rounded-full bg-teal-100 px-2 py-0.5 text-[10px] font-bold text-teal-700">Sent ✓</button>
                    : m.invoice_basis_state === 'ready' ? <button onClick={() => setIbModal(m.report_id)} className="flex items-center gap-1 rounded-full bg-navy px-2 py-0.5 text-[10px] font-bold text-white"><Send size={10} /> Send</button>
                    : m.invoice_basis_state === 'preview' ? <button onClick={() => setIbModal(m.report_id)} className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-600">Preview</button>
                    : <button onClick={() => onNewPeriod(+m.period.slice(0, 4), +m.period.slice(5)))} className="text-[10px] font-semibold text-blue-600">+ Add</button>}</td>
                </tr>
              );
            })}
            <tr className="bg-slate-50 font-bold text-navy"><td className="px-2 py-2" colSpan={2}>Total {d.totals.total_hours}h · {money(d.totals.total_expected_amount, cur)}</td><td className="px-2 py-2" colSpan={3}>Remaining {money(d.totals.remaining_amount, cur)} ({d.totals.remaining_hours}h)</td><td colSpan={4} className="px-2 py-2 text-right"><button onClick={() => window.print()} className="rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-semibold">Generate Invoice Basis PDF</button></td></tr>
          </tbody>
        </table>
      </Card>
      {/* mobile cards */}
      <div className="space-y-2 md:hidden">
        {periods.map((m: any) => {
          const st = STATUS_STYLE[m.status] || STATUS_STYLE.empty;
          return (
            <Card key={m.period} className="p-3">
              <div className="flex items-center gap-2">
                <button className="text-sm font-bold text-navy underline" onClick={() => m.report_id ? onOpenPeriod(m.report_id, 'Overview') : onNewPeriod(+m.period.slice(0, 4), +m.period.slice(5)))}>{m.label}</button>
                <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold', st.pill)}>{st.label}</span>
                <span className="flex-1" />
                <span className="text-[11px] tabular">{m.logged_hours}h · {money(m.expected_amount, cur)}</span>
              </div>
              <div className="mt-2 flex gap-1 overflow-x-auto">
                {m.weeks.map((w: any) => (
                  <div key={w.iso_week} className="w-[118px] shrink-0"><WeekGanttBar w={w} st={m.status === 'empty' ? 'empty' : m.status} onClick={() => m.report_id ? onOpenPeriod(m.report_id, 'Time Entries', w.week_start) : onNewPeriod(+m.period.slice(0, 4), +m.period.slice(5)), w.week_start)} /></div>
                ))}
              </div>
            </Card>
          );
        })}
      </div>
      {ibModal && <InvoiceBasisModal reportId={ibModal} onClose={() => { setIbModal(null); load(); }} />}
      {ibSendAll && <InvoiceBasisModal reportId={d.months.filter((m: any) => m.invoice_basis_state === 'ready').map((m: any) => m.report_id)[0] || ''} multi onClose={() => { setIbSendAll(false); load(); }} />}
    </div>
  );
}
