import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { inputCls } from '../ui';
import { Modal, useToast } from '../Dialog';
import { Send } from 'lucide-react';

export default function InvoiceBasisModal({ reportId, onClose }: { reportId: string; multi?: boolean; onClose: () => void }) {
  const toast = useToast();
  const [ib, setIb] = useState<any>(null);
  const [to, setTo] = useState('');
  const [subject, setSubject] = useState('');
  const [note, setNote] = useState('');
  const [mark, setMark] = useState(true);
  const [sending, setSending] = useState(false);
  useEffect(() => {
    if (reportId) api<any>('/timereports/invoice-basis?report_id=' + reportId).then(d => { setIb(d); setTo(d.suggested_recipients[0] || ''); setSubject(`Invoice Basis ${d.invoice_basis_ref} — ${d.period}`); }).catch(() => {});
  }, [reportId]);
  const send = async () => {
    setSending(true);
    try {
      await api('/timereports/invoice-basis/send', 'POST', { report_ids: [reportId], to, subject, cover_note: note, mark_as_invoiced: mark });
      toast.push('success', 'Invoice basis sent ✓'); onClose();
    } catch (e: any) { toast.push('error', String(e)); } finally { setSending(false); }
  };
  const csv = () => {
    if (!ib) return;
    const rows = [['date', 'week', 'project', 'rate_type', 'hours', 'rate', 'amount', 'note'], ...ib.daily_entries.map((e: any) => [e.date, e.iso_week, e.project_id, e.rate_type, e.hours, e.rate, e.amount, e.note])];
    const a = document.createElement('a');
    a.href = 'data:text/csv;charset=utf-8,' + encodeURIComponent(rows.map((r: any) => r.map((c: any) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n'));
    a.download = 'invoice_basis.csv'; a.click();
  };
  return (
    <Modal wide title={ib ? `Invoice Basis ${ib.invoice_basis_ref}` : 'Invoice Basis'} subtitle={ib ? `${ib.period} · ${ib.contract?.name} · ${ib.status}` : ''} onClose={onClose}
      footer={<>
        <button onClick={onClose} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">Cancel</button>
        <button onClick={csv} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">Download CSV</button>
        <button onClick={() => window.print()} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">Print / PDF</button>
        <button onClick={send} disabled={sending || !to} className="flex items-center gap-1 rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40"><Send size={12} /> {sending ? 'Sending…' : 'Send Invoice Basis'}</button>
      </>}>
      {!ib ? <div className="text-sm text-slate-400">Loading…</div> : (
        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <div><b>Customer:</b> {ib.customer?.name}</div><div><b>Contract:</b> {ib.contract?.name} ({ib.contract?.supplier_contract_id})</div>
            <div><b>Role:</b> {ib.contract?.contract_role}</div><div><b>Program:</b> {ib.program?.name}</div>
            <div><b>Worker:</b> {ib.worker?.name}</div><div><b>Period:</b> {ib.period} v{ib.version}</div>
          </div>
          <div className="glass-recess rounded-xl p-3">
            <b>Period:</b> {ib.totals.total_hours}h = {ib.totals.total_amount} {ib.contract?.currency} · <b>Prior billed:</b> {ib.totals.prior_billed_amount} · <b>Remaining:</b> {ib.totals.remaining_budget_after} ({ib.totals.remaining_hours_after}h)
          </div>
          <div><b>Weekly summary</b>
            <table className="mt-1 w-full text-[11px]"><thead><tr className="border-b text-left text-slate-400"><th>Week</th><th>Std</th><th>OT</th><th>Standby</th><th>Travel</th><th>Total</th><th>Amt</th></tr></thead>
            <tbody>{ib.weekly_breakdown.map((w: any) => <tr key={w.iso_week} className="border-b border-slate-100"><td>{w.iso_week}</td><td>{w.standard_hours}</td><td>{w.overtime_hours}</td><td>{w.standby_hours}</td><td>{w.travel_hours}</td><td className="font-bold">{w.total_hours}</td><td className="tabular">{w.amount}</td></tr>)}</tbody></table>
          </div>
          <div><b>Daily entries ({ib.daily_entries.length})</b>
            <table className="mt-1 w-full text-[11px]"><thead><tr className="border-b text-left text-slate-400"><th>Date</th><th>Project</th><th>Type</th><th>h</th><th>Rate</th><th>Amt</th></tr></thead>
            <tbody>{ib.daily_entries.slice(0, 60).map((e: any, i: number) => <tr key={i} className="border-b border-slate-100"><td className="tabular">{e.date}</td><td>{e.project_id}</td><td>{e.rate_type}</td><td className="tabular">{e.hours}</td><td className="tabular">{e.rate}</td><td className="tabular">{e.amount}</td></tr>)}</tbody></table>
          </div>
          <div className="space-y-1 border-t border-slate-200 pt-2">
            <input value={to} onChange={e => setTo(e.target.value)} placeholder="To *" className={inputCls + ' w-full py-1.5 text-xs'} />
            <input value={subject} onChange={e => setSubject(e.target.value)} placeholder="Subject" className={inputCls + ' w-full py-1.5 text-xs'} />
            <textarea value={note} onChange={e => setNote(e.target.value)} placeholder="Cover note (optional)" rows={2} className={inputCls + ' w-full py-1.5 text-xs'} />
            <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600"><input type="checkbox" checked={mark} onChange={e => setMark(e.target.checked)} /> Mark as Invoiced after sending</label>
          </div>
        </div>
      )}
    </Modal>
  );
}
