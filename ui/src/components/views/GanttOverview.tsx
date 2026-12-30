import { useCallback, useEffect, useState } from 'react';
import { Plus, Send } from 'lucide-react';
import { api } from '../../lib/api';
import { cn } from '../../utils';
import { Card, EmptyState, ErrorState, LoadingState, inputCls } from '../ui';
import RowActionMenu from '../RowActionMenu';
import InvoiceBasisModal from './InvoiceBasisModal';

const BAR_STYLE: Record<string, React.CSSProperties> = {
  paid: { background: '#0F766E', color: '#FFFFFF' },
  invoiced: { background: '#4F46E5', color: '#FFFFFF' },
  approved: { background: '#059669', color: '#FFFFFF' },
  submitted: { background: '#D97706', color: '#FFFFFF' },
  draft: { background: '#0284C7', color: '#FFFFFF' },
  entered: { background: '#0284C7', color: '#FFFFFF' },
  empty: { background: '#E2E8F0', color: '#475569', border: '1px dashed #94A3B8' },
};
const STATUS_STYLE: Record<string, { pill: string; label: string }> = {
  paid: { pill: 'bg-teal-100 text-teal-800', label: 'Paid ✓' },
  invoiced: { pill: 'bg-indigo-100 text-indigo-800', label: 'Invoiced' },
  approved: { pill: 'bg-emerald-100 text-emerald-700', label: 'Approved' },
  submitted: { pill: 'bg-amber-100 text-amber-800', label: 'Submitted' },
  draft: { pill: 'bg-sky-100 text-sky-700', label: 'Entered' },
  entered: { pill: 'bg-sky-100 text-sky-700', label: 'Entered' },
  empty: { pill: 'bg-slate-100 text-slate-500', label: '—' },
};
const money = (value: any, currency: string) => value == null ? '—' : `${Number(value).toLocaleString('sv-SE', { maximumFractionDigits: 0 })} ${currency}`;

function WeekGanttBar({ week, status, onClick }: { week: any; status: string; onClick: () => void }) {
  const style = BAR_STYLE[status] || BAR_STYLE.empty;
  const fill = Math.max(0, Math.min(100, Number(week.fill_pct) || 0));
  return (
    <button type="button" onClick={onClick} aria-label={`${week.iso_week}: ${week.logged_hours} hours, ${week.week_start} to ${week.week_end}`} title={`${week.week_start} → ${week.week_end} · ${week.logged_hours}h · ${week.expected_amount}`} className="relative flex h-[30px] w-full min-w-[112px] items-center overflow-hidden rounded-full px-2.5 text-left transition hover:brightness-110" style={style}>
      {status !== 'empty' && <span className="absolute inset-y-0 left-0 bg-white/30" style={{ width: `${week.logged_hours > 0 ? Math.max(fill, 12) : 0}%` }} />}
      <span className="relative z-10 text-[10px] font-bold tabular">{week.iso_week} · {week.logged_hours}h</span>
    </button>
  );
}

export default function GanttOverview({ onOpenPeriod, onNewPeriod }: { onOpenPeriod: (rid: string, tab?: string, week?: string) => void; onNewPeriod: (year: number, month: number, week?: string) => void }) {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [year, setYear] = useState('all');
  const [programId, setProgramId] = useState('');
  const [contractId, setContractId] = useState('');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [invoiceIds, setInvoiceIds] = useState<string[] | null>(null);
  const load = useCallback(() => {
    const params = new URLSearchParams();
    if (year !== 'all') params.set('year', year);
    if (programId) params.set('program_id', programId);
    if (contractId) params.set('contract_id', contractId);
    if (query) params.set('q', query);
    if (statusFilter) params.set('status', statusFilter);
    api<any>('/timereports/overview-gantt?' + params.toString()).then(setData).catch(reason => setError(String(reason)));
  }, [year, programId, contractId, query, statusFilter]);
  useEffect(() => { load(); }, [load]);
  if (!data) return error ? <ErrorState message={error} /> : <LoadingState label="Loading overview…" />;
  const kpis = data.kpis;
  const currency = data.active_contract?.currency || 'SEK';
  const contract = data.active_contract || {};
  const currentMonth = new Date().toISOString().slice(0, 7);
  const periods = [...(data.periods || data.months || [])].sort((a, b) => {
    if (a.period === currentMonth) return -1;
    if (b.period === currentMonth) return 1;
    if (a.period < currentMonth && b.period < currentMonth) return b.period.localeCompare(a.period);
    if (a.period > currentMonth && b.period > currentMonth) return a.period.localeCompare(b.period);
    return a.period < currentMonth ? -1 : 1;
  });
  const programs = Array.from(new Map(periods.filter((period: any) => period.program_id).map((period: any) => [period.program_id, period.program_name])).entries());
  const contracts = Array.from(new Map(periods.filter((period: any) => period.contract_id).map((period: any) => [period.contract_id, period.contract_name])).entries());
  const readyIds = periods.filter((period: any) => period.invoice_basis_state === 'ready' && period.report_id).map((period: any) => period.report_id);
  const openNew = () => onNewPeriod(new Date().getFullYear(), new Date().getMonth() + 1);
  const invoiceActions = (period: any) => [
    { label: 'Open period', onClick: () => onOpenPeriod(period.report_id, 'Overview') },
    { label: period.invoice_basis_state === 'sent' ? 'View sent Invoice Basis' : 'Preview Invoice Basis', onClick: () => setInvoiceIds([period.report_id]) },
    ...(period.invoice_basis_state === 'ready' ? [{ label: 'Send Invoice Basis', icon: Send, onClick: () => setInvoiceIds([period.report_id]) }] : []),
  ];
  return (
    <div className="min-w-0 space-y-4">
      {error && <ErrorState message={error} />}
      <div className="flex flex-wrap items-center gap-2"><div><div className="text-[10px] uppercase tracking-wide text-slate-500">The Hub › Time Reporting Overview</div><h2 className="text-lg font-bold text-navy">Time Reporting Overview</h2><div className="text-[11px] text-slate-500">{data.totals.total_hours}h · {data.totals.week_count} weeks · {data.totals.period_count} created periods</div></div><span className="flex-1" /><button type="button" onClick={openNew} className="flex items-center gap-1 rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white"><Plus size={13} />New Period</button><RowActionMenu label="Invoice overview actions" actions={[{ label: `Send All Ready Invoice Basis (${readyIds.length})`, icon: Send, disabled: readyIds.length === 0, onClick: () => setInvoiceIds(readyIds) }, { label: 'Print / PDF Overview', divider: true, onClick: () => window.print() }]} /></div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4"><select aria-label="Year filter" value={year} onChange={event => setYear(event.target.value)} className={inputCls + ' py-1.5 text-xs'}><option value="all">All Years</option>{(data.available_years || []).map((option: string) => <option key={option}>{option}</option>)}</select><select aria-label="Program filter" value={programId} onChange={event => setProgramId(event.target.value)} className={inputCls + ' py-1.5 text-xs'}><option value="">All Programs</option>{programs.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select><select aria-label="Contract filter" value={contractId} onChange={event => setContractId(event.target.value)} className={inputCls + ' py-1.5 text-xs'}><option value="">All Contracts</option>{contracts.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select><input aria-label="Search Gantt periods" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search…" className={inputCls + ' py-1.5 text-xs'} /></div>
      <Card className="p-4"><div className="grid gap-4 lg:grid-cols-[1fr_2fr]"><div><div className="text-base font-extrabold text-navy">{contract.customer_name || contract.name || 'All Customers'}</div><div className="text-[11px] text-slate-500">{contract.contract_role || 'All created periods'}</div><span className="mt-1 inline-block rounded-full bg-navy/10 px-2 py-0.5 text-[10px] font-bold text-navy">{contract.supplier_contract_id || contract.id || ''} · {contract.default_hourly_rate ?? '—'} {currency}/h</span></div><div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">{[['Contract Amount', money(kpis.contract_amount, currency), `${kpis.contract_hours}h`], ['Expected Total', money(kpis.expected_total_amount, currency), `${kpis.expected_total_hours}h`], ['Remaining', money(kpis.remaining_amount, currency), `${kpis.remaining_hours}h left`], [`This month (${kpis.current_month_label})`, money(kpis.current_month_amount, currency), `${kpis.current_month_hours}h`]].map(([label, value, sub]) => <div key={label} className="glass-recess rounded-xl px-3 py-2"><div className="text-[9px] font-bold uppercase text-slate-500">{label}</div><div className="text-sm font-extrabold tabular text-navy">{value}</div><div className="text-[10px] text-slate-500">{sub}</div></div>)}</div></div><div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-200/60"><div className={cn('h-2 rounded-full transition-all', kpis.over_budget ? 'bg-rose-500' : 'bg-blue-500')} style={{ width: `${Math.max(0, Math.min(100, kpis.consumed_pct || 0))}%` }} /></div></Card>
      <div className="flex flex-wrap gap-2">{Object.entries(data.status_totals || {}).map(([status, value]: [string, any]) => <button type="button" key={status} aria-pressed={statusFilter === status} onClick={() => setStatusFilter(statusFilter === status ? '' : status)} className={cn('glass-panel flex items-center rounded-full px-3 py-1.5 text-[11px] font-semibold', statusFilter === status && 'ring-2 ring-blue-400')}><span className={cn('mr-1.5 inline-block h-2 w-2 rounded-full', STATUS_STYLE[status]?.pill)} />{STATUS_STYLE[status]?.label || status} · {value.hours}h</button>)}</div>
      {periods.length === 0 ? <Card className="p-8 text-center"><EmptyState>No time reporting periods created yet.</EmptyState><button type="button" onClick={openNew} className="btn-glass-primary mt-3 px-4 py-2 text-xs font-bold">+ New Period</button></Card> : <>
        <Card className="hidden min-w-0 overflow-hidden p-0 md:block"><div className="max-w-full overflow-x-auto"><table className="w-full min-w-[980px] text-xs"><thead><tr className="border-b border-slate-200 text-left text-[10px] uppercase text-slate-400">{['Month', 'Logged', 'Expected', 'Week 1', 'Week 2', 'Week 3', 'Week 4', 'Week 5', 'Status', 'Invoice Basis'].map(header => <th key={header} className="px-2 py-2">{header}</th>)}</tr></thead><tbody>{periods.map((period: any) => { const status = STATUS_STYLE[period.status] || STATUS_STYLE.empty; return <tr key={period.report_id || period.period} className="border-b border-slate-100"><td className="sticky left-0 z-10 bg-white/80 px-2 py-2 backdrop-blur"><button type="button" className="font-bold text-navy hover:underline" onClick={() => onOpenPeriod(period.report_id, 'Overview')}>{period.label}</button></td><td className="px-2 py-2 tabular">{period.logged_hours}h</td><td className="px-2 py-2 tabular">{money(period.expected_amount, period.currency || currency)}</td>{[0, 1, 2, 3, 4].map(index => { const week = period.weeks[index]; return <td key={week ? week.week_start : `empty-slot-${index + 1}`} className="px-1 py-1.5">{week && <WeekGanttBar week={week} status={period.status} onClick={() => onOpenPeriod(period.report_id, 'Time Entries', week.week_start)} />}</td>; })}<td className="px-2 py-2"><span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold', status.pill)}>{status.label}</span></td><td className="px-2 py-2 text-right"><RowActionMenu label={`Invoice actions for ${period.label}`} actions={invoiceActions(period)} /></td></tr>; })}<tr className="bg-slate-50 font-bold text-navy"><td className="px-2 py-2" colSpan={3}>Total {data.totals.total_hours}h · {money(data.totals.total_expected_amount, currency)}</td><td className="px-2 py-2" colSpan={7}>Remaining {money(data.totals.remaining_amount, currency)} ({data.totals.remaining_hours}h)</td></tr></tbody></table></div></Card>
        <div className="space-y-2 md:hidden">{periods.map((period: any) => { const status = STATUS_STYLE[period.status] || STATUS_STYLE.empty; return <Card key={period.report_id || period.period} className="min-w-0 p-3"><div className="flex flex-wrap items-center gap-2"><button type="button" className="text-sm font-bold text-navy underline" onClick={() => onOpenPeriod(period.report_id, 'Overview')}>{period.label}</button><span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold', status.pill)}>{status.label}</span><span className="flex-1" /><span className="text-[11px] tabular">{period.logged_hours}h · {money(period.expected_amount, period.currency || currency)}</span></div><div className="mt-2 flex max-w-full gap-1 overflow-x-auto pb-1">{period.weeks.map((week: any) => <div key={week.iso_week} className="w-[112px] shrink-0"><WeekGanttBar week={week} status={period.status} onClick={() => onOpenPeriod(period.report_id, 'Time Entries', week.week_start)} /></div>)}</div><div className="mt-1 flex justify-end"><RowActionMenu label={`Invoice actions for ${period.label}`} actions={invoiceActions(period)} /></div></Card>; })}</div>
      </>}
      {invoiceIds && <InvoiceBasisModal reportIds={invoiceIds} onClose={() => { setInvoiceIds(null); load(); }} />}
    </div>
  );
}
