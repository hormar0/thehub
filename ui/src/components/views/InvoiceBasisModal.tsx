import { useEffect, useState } from 'react';
import { Send } from 'lucide-react';
import { api } from '../../lib/api';
import { downloadTextToHub } from '../../lib/fileExport';
import { ErrorState, LoadingState, inputCls } from '../ui';
import { Modal, useToast } from '../Dialog';

export default function InvoiceBasisModal({ reportIds, onClose }: { reportIds: string[]; onClose: () => void }) {
  const toast = useToast();
  const [items, setItems] = useState<any[]>([]);
  const [activeId, setActiveId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [to, setTo] = useState('');
  const [subject, setSubject] = useState('');
  const [note, setNote] = useState('');
  const [mark, setMark] = useState(true);
  const [sending, setSending] = useState(false);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    if (!reportIds.length) {
      setError('No approved reports are ready to send.');
      setLoading(false);
      return;
    }
    Promise.all(reportIds.map(reportId => api<any>('/timereports/invoice-basis?report_id=' + encodeURIComponent(reportId)))).then(results => {
      if (!active) return;
      setItems(results);
      setActiveId(results[0]?.invoice_basis_ref || reportIds[0]);
      const recipients = Array.from(new Set(results.flatMap(result => result.suggested_recipients || [])));
      setTo(recipients[0] || '');
      setSubject(results.length === 1 ? `Invoice Basis ${results[0].invoice_basis_ref} — ${results[0].period}` : `Invoice Basis — ${results.length} reports`);
    }).catch(reason => { if (active) setError(String(reason)); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reportIds]);
  const active = items.find(item => (item.report?.id || item.invoice_basis_ref) === activeId) || items[0];
  const send = async () => {
    setSending(true);
    setError('');
    try {
      const result = await api<any>('/timereports/invoice-basis/send', 'POST', { report_ids: items.map(item => item.report?.id || item.invoice_basis_ref?.replace(/^IB-/, '')), to, subject, cover_note: note, mark_as_invoiced: mark });
      toast.push('success', `Invoice basis sent for ${result.sent.length} report${result.sent.length === 1 ? '' : 's'}`);
      onClose();
    } catch (reason) { setError(String(reason)); } finally { setSending(false); }
  };
  const downloadCsv = async () => {
    const rows = [['report_id', 'date', 'week', 'project', 'rate_type', 'hours', 'rate', 'amount', 'note'], ...items.flatMap(item => (item.daily_entries || []).map((entry: any) => [item.report?.id || item.invoice_basis_ref, entry.date, entry.iso_week, entry.project_id, entry.rate_type, entry.hours, entry.rate, entry.amount, entry.note]))];
    const csv = rows.map((row: any[]) => row.map((value: any) => `"${String(value ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    try {
      await downloadTextToHub('invoice_basis.csv', csv, 'text/csv;charset=utf-8');
    } catch (reason) { toast.push('error', String(reason)); }
  };
  return (
    <Modal wide title={items.length > 1 ? `Invoice Basis — ${items.length} reports` : active ? `Invoice Basis ${active.invoice_basis_ref}` : 'Invoice Basis'} subtitle={active ? `${active.period} · ${active.contract?.name} · ${active.status}` : ''} onClose={onClose} footer={<><button type="button" onClick={onClose} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">Cancel</button><button type="button" disabled={!items.length} onClick={downloadCsv} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 disabled:opacity-40">Download CSV</button><button type="button" onClick={() => window.print()} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">Print / PDF</button><button type="button" onClick={send} disabled={sending || !to || !items.length} className="flex items-center gap-1 rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40"><Send size={12} />{sending ? 'Sending…' : `Send Invoice Basis${items.length > 1 ? ` (${items.length})` : ''}`}</button></>}>
      {loading ? <LoadingState /> : error && !items.length ? <ErrorState message={error} /> : active && <div className="space-y-3 text-xs">
        {error && <ErrorState message={error} />}
        {items.length > 1 && <div className="flex max-w-full gap-1 overflow-x-auto pb-1">{items.map(item => { const id = item.report?.id || item.invoice_basis_ref; return <button type="button" key={id} aria-pressed={active === item} onClick={() => setActiveId(id)} className={`shrink-0 rounded-full px-3 py-1 text-[10px] font-bold ${active === item ? 'bg-navy text-white' : 'bg-slate-100 text-slate-600'}`}>{item.period} · {id}</button>; })}</div>}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2"><div><b>Customer:</b> {active.customer?.name}</div><div><b>Contract:</b> {active.contract?.name} ({active.contract?.supplier_contract_id})</div><div><b>Role:</b> {active.contract?.contract_role}</div><div><b>Program:</b> {active.program?.name}</div><div><b>Worker:</b> {active.worker?.name}</div><div><b>Period:</b> {active.period} v{active.version}</div></div>
        <div className="glass-recess rounded-xl p-3"><b>Period:</b> {active.totals.total_hours}h = {active.totals.total_amount} {active.contract?.currency} · <b>Prior billed:</b> {active.totals.prior_billed_amount} · <b>Remaining:</b> {active.totals.remaining_budget_after} ({active.totals.remaining_hours_after}h)</div>
        <div className="max-w-full overflow-x-auto"><b>Weekly summary</b><table className="mt-1 w-full min-w-[560px] text-[11px]"><thead><tr className="border-b text-left text-slate-400"><th>Week</th><th>Std</th><th>OT</th><th>Standby</th><th>Travel</th><th>Total</th><th>Amount</th></tr></thead><tbody>{active.weekly_breakdown.map((week: any) => <tr key={week.iso_week} className="border-b border-slate-100"><td>{week.iso_week}</td><td>{week.standard_hours}</td><td>{week.overtime_hours}</td><td>{week.standby_hours}</td><td>{week.travel_hours}</td><td className="font-bold">{week.total_hours}</td><td className="tabular">{week.amount}</td></tr>)}</tbody></table></div>
        <div className="max-w-full overflow-x-auto"><b>Daily entries ({active.daily_entries.length})</b><table className="mt-1 w-full min-w-[560px] text-[11px]"><thead><tr className="border-b text-left text-slate-400"><th>Date</th><th>Project</th><th>Type</th><th>Hours</th><th>Rate</th><th>Amount</th></tr></thead><tbody>{active.daily_entries.slice(0, 60).map((entry: any) => <tr key={entry.entry_id || `${entry.date}-${entry.project_id}-${entry.rate_type}-${entry.note}`} className="border-b border-slate-100"><td className="tabular">{entry.date}</td><td>{entry.project_id}</td><td>{entry.rate_type}</td><td className="tabular">{entry.hours}</td><td className="tabular">{entry.rate}</td><td className="tabular">{entry.amount}</td></tr>)}</tbody></table></div>
        <div className="space-y-2 border-t border-slate-200 pt-2"><label className="block text-[11px] font-semibold text-slate-500">To *<input aria-label="Invoice recipient" type="email" value={to} onChange={event => setTo(event.target.value)} className={inputCls + ' mt-1 py-1.5 text-xs'} /></label><label className="block text-[11px] font-semibold text-slate-500">Subject<input aria-label="Invoice subject" value={subject} onChange={event => setSubject(event.target.value)} className={inputCls + ' mt-1 py-1.5 text-xs'} /></label><label className="block text-[11px] font-semibold text-slate-500">Cover note (optional)<textarea aria-label="Invoice cover note" value={note} onChange={event => setNote(event.target.value)} rows={2} className={inputCls + ' mt-1 py-1.5 text-xs'} /></label><label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600"><input type="checkbox" checked={mark} onChange={event => setMark(event.target.checked)} />Mark approved reports as Invoiced after sending</label></div>
      </div>}
    </Modal>
  );
}
