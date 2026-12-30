import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { cn } from '../../utils';
import { Card, ErrorState } from '../ui';
import { ConfirmDialog, Modal } from '../Dialog';

const CERT_DEFAULT = 'The hours submitted are the basis for the Self Billing invoice once your time report has been approved. You cannot change the reported hours for this period once it has been submitted. By submitting this time report you certify that you understand this and that all hours (standard hours & overtime / standby / travel hours) reported are correct and that you have reported the same amount of hours to the Client.';

function initials(name: string) {
  return (name || '?').split(/\s+/).map(word => word[0]).join('').slice(0, 2).toUpperCase();
}
function avatarColor(name: string) {
  const hues = [210, 160, 20, 280, 120, 0, 340];
  let hash = 0;
  for (const character of name || '?') hash = (hash * 31 + character.charCodeAt(0)) % 997;
  return `hsl(${hues[hash % hues.length]} 60% 45%)`;
}
const fmtMoney = (value: number, currency: string) => `${Number(value || 0).toLocaleString('sv-SE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
const fmtHm = (hours: number) => { const minutes = Math.round((hours || 0) * 60); return `${Math.floor(minutes / 60)}h ${minutes % 60}m`; };
const secondaryCls = 'rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600';

export default function PeriodOverview({ detail, onChanged }: { detail: any; onChanged: () => void }) {
  const report = detail.report;
  const contract = detail.contract || {};
  const budget = detail.budget || {};
  const [open, setOpen] = useState({ general: true, contacts: true });
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [invoice, setInvoice] = useState<any | null>(null);
  const [maxMb, setMaxMb] = useState(5);
  const [busy, setBusy] = useState(false);
  const currency = contract.currency || 'SEK';
  const rate = contract.default_hourly_rate || 0;
  const reported = budget.reported_hours || 0;
  const taskLabel = contract.default_task_label || contract.worker_name || report.worker_name || report.owner;
  const reportedAmount = budget.reported_amount || 0;
  const remainingHours = budget.remaining_hours ?? 0;
  const remainingAmount = budget.remaining_amount ?? 0;
  const locked = report.status !== 'draft';
  const incomplete = !contract.name && !contract.client_name;

  useEffect(() => {
    api<any>('/settings').then(settings => {
      const value = (settings.program_settings || []).find((item: any) => item.key === 'billing_pdf_max_mb')?.value;
      if (value && Number(value) > 0) setMaxMb(Number(value));
    }).catch(() => {});
  }, []);

  const upload = async (file: File | undefined) => {
    setError('');
    setMessage('');
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.pdf')) {
      setError('Only PDF files are allowed.');
      return;
    }
    if (file.size > maxMb * 1024 * 1024) {
      setError(`File exceeds the ${maxMb} MB limit.`);
      return;
    }
    setBusy(true);
    try {
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1]);
        reader.onerror = () => reject(new Error('Could not read the PDF'));
        reader.readAsDataURL(file);
      });
      await api('/timereports/attachment', 'POST', { id: report.id, name: file.name, size: file.size, data });
      setMessage('Attachment uploaded');
      onChanged();
    } catch (reason) { setError(String(reason)); } finally { setBusy(false); }
  };
  const removeAttachment = async () => {
    setBusy(true);
    setError('');
    try {
      await api('/timereports/attachment', 'POST', { id: report.id, remove: true });
      onChanged();
    } catch (reason) { setError(String(reason)); } finally { setBusy(false); }
  };
  const showInvoice = async () => {
    setError('');
    try { setInvoice(await api<any>('/timereports/invoice?report_id=' + report.id)); } catch (reason) { setError(String(reason)); }
  };
  const submit = async () => {
    if (reported <= 0) {
      setError('Add at least one hour before submitting.');
      setConfirmOpen(false);
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api('/timereports/status', 'POST', { id: report.id, status: 'submitted' });
      setConfirmOpen(false);
      onChanged();
    } catch (reason) { setError(String(reason)); } finally { setBusy(false); }
  };

  return (
    <div className="min-w-0 pb-28">
      {error && <div className="mb-3"><ErrorState message={error} /></div>}
      {message && <div role="status" className="mb-3 rounded-lg bg-emerald-50 p-2 text-xs font-semibold text-emerald-700">{message}</div>}
      <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">{contract.notice_text || CERT_DEFAULT}</div>
      {incomplete && <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">This period is not linked to a contract. <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('hub:goto', { detail: 'settings' }))} className="font-bold underline">Open Settings</button>.</div>}
      <Card className="mb-4 p-4"><div className="mb-2 truncate text-sm font-bold text-navy" title={contract.name || 'Contract'}>{contract.name || 'Contract'}</div><div className="max-w-full overflow-x-auto"><table className="w-full min-w-[560px] text-xs"><thead><tr className="border-b border-slate-200 text-left text-[10px] uppercase text-slate-400"><th className="px-2 py-1.5">Task</th><th className="px-2 py-1.5">Reported / Remaining time</th><th className="px-2 py-1.5">Rate</th><th className="px-2 py-1.5 text-right">Reported / Remaining amount</th></tr></thead><tbody>{reported > 0 && <tr className="border-b border-slate-100"><td className="px-2 py-2 font-semibold">{taskLabel}</td><td className="px-2 py-2 tabular">{fmtHm(reported)}</td><td className="px-2 py-2 tabular">{rate.toFixed(2)} {currency}/h</td><td className="px-2 py-2 text-right tabular">{fmtMoney(reportedAmount, currency)}</td></tr>}<tr className="font-bold text-navy"><td className="px-2 py-2">Total hours</td><td className="px-2 py-2 tabular">{fmtHm(reported)} / {fmtHm(remainingHours)}</td><td /><td className={cn('px-2 py-2 text-right tabular', budget.budget_shortfall_warning && 'text-amber-600')}>{fmtMoney(reportedAmount, currency)} / {fmtMoney(remainingAmount, currency)}</td></tr></tbody></table></div></Card>
      {contract.allow_pdf_attachment !== 0 && <Card className="mb-4 p-4"><div className="mb-2 text-sm font-bold text-navy">Attachment</div>{report.attachment_name ? <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs"><span className="min-w-0 flex-1 break-words font-semibold">📄 {report.attachment_name}</span><span className="text-slate-400 tabular">({(report.attachment_size / 1024).toFixed(0)} KB)</span>{!locked && <button type="button" disabled={busy} onClick={removeAttachment} className="rounded border border-rose-300 px-1.5 py-0.5 text-[10px] text-rose-600 disabled:opacity-40">Remove</button>}</div> : !locked ? <label className="flex cursor-pointer flex-col items-center rounded-xl border-2 border-dashed border-slate-300 px-4 py-6 text-center text-xs text-slate-500 hover:border-blue-400">Drop a PDF here or click to upload (max {maxMb} MB)<input aria-label="Upload PDF attachment" type="file" accept="application/pdf" disabled={busy} className="hidden" onChange={event => upload(event.target.files?.[0])} /></label> : <div className="text-xs text-slate-400">No attachment.</div>}</Card>}
      <Card className="mb-4 p-0"><button type="button" aria-expanded={open.general} onClick={() => setOpen({ ...open, general: !open.general })} className="flex w-full items-center px-4 py-3 text-sm font-bold text-navy">General information<span className="ml-auto">{open.general ? '▾' : '▸'}</span></button>{open.general && <div className="border-t border-slate-200 px-4 py-3 text-xs">{[['Client', contract.client_name], ['Start date', contract.start_date], ['End date', contract.end_date], ['Contract name', contract.name], ['Supplier contract ID', contract.supplier_contract_id], ['Total Budget', contract.total_budget ? fmtMoney(contract.total_budget, currency) : '—']].map(([key, value]) => <div key={key} className="grid grid-cols-2 gap-2 border-b border-slate-100 py-1.5"><span className="font-semibold text-slate-500">{key}</span><span className="min-w-0 break-words tabular">{value || '—'}</span></div>)}</div>}</Card>
      <Card className="mb-4 p-0"><button type="button" aria-expanded={open.contacts} onClick={() => setOpen({ ...open, contacts: !open.contacts })} className="flex w-full items-center px-4 py-3 text-sm font-bold text-navy">Contacts<span className="ml-auto">{open.contacts ? '▾' : '▸'}</span></button>{open.contacts && <div className="border-t border-slate-200 px-4 py-3">{[['Worker', contract.worker_name || report.worker_name || report.owner], ['Client contact', contract.client_contact_name], ['Supplier contact', contract.supplier_contact_name], ['Time reporter', contract.time_reporter_same_as_worker ? (contract.worker_name || report.owner) : contract.time_reporter_name]].map(([key, value]) => <div key={key} className="flex items-center gap-2.5 border-b border-slate-100 py-2 text-xs"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white" style={{ background: avatarColor(value || key) }}>{initials(value || key)}</span><div className="min-w-0"><div className="break-words font-bold">{value || '—'}</div><div className="text-[10px] text-slate-400">{key}</div></div></div>)}</div>}</Card>
      <Card className="mb-4 p-4"><div className="mb-2 text-sm font-bold text-navy">Invoice for this period</div><button type="button" onClick={showInvoice} className={secondaryCls}>📄 View / print invoice</button></Card>
      {locked ? <div className="modal-surface fixed bottom-4 left-1/2 z-40 -translate-x-1/2 rounded-2xl px-6 py-3 text-center text-xs font-bold text-slate-600 shadow-lg">Status: {report.status}</div> : <div className="fixed bottom-4 left-1/2 z-40 w-full max-w-md -translate-x-1/2 px-4"><div className="modal-surface rounded-2xl p-3 text-center shadow-xl"><button type="button" onClick={() => setConfirmOpen(true)} className="w-full rounded-xl bg-navy py-2.5 text-sm font-bold text-white">Submit for approval</button></div></div>}
      {invoice && <Modal wide title={`Invoice ${invoice.invoice_no}`} subtitle={`${invoice.period_start} → ${invoice.period_end} · Status: ${invoice.status}`} onClose={() => setInvoice(null)} footer={<><button type="button" onClick={() => window.print()} className={secondaryCls}>Print</button><button type="button" onClick={() => setInvoice(null)} className={secondaryCls}>Close</button></>}><div className="mb-3 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2"><div><span className="font-semibold text-slate-500">Client: </span>{invoice.client || '—'}</div><div><span className="font-semibold text-slate-500">Contract: </span>{invoice.contract_name || '—'}</div><div><span className="font-semibold text-slate-500">Supplier contract ID: </span>{invoice.supplier_contract_id || '—'}</div><div><span className="font-semibold text-slate-500">Worker: </span>{invoice.worker}</div><div><span className="font-semibold text-slate-500">Project: </span>{invoice.project_name}</div><div><span className="font-semibold text-slate-500">Rate: </span>{invoice.rate.toFixed(2)} {invoice.currency}/h</div></div><div className="max-w-full overflow-x-auto"><table className="mb-3 w-full min-w-[520px] text-xs"><thead><tr className="border-b border-slate-200 text-left text-[10px] uppercase text-slate-400"><th className="px-2 py-1.5">Date</th><th className="px-2 py-1.5">Project</th><th className="px-2 py-1.5 text-right">Hours</th><th className="px-2 py-1.5 text-right">Amount</th></tr></thead><tbody>{invoice.lines.map((line: any, index: number) => <tr key={`${line.date}-${line.project}-${index}`} className="border-b border-slate-100"><td className="px-2 py-1.5 tabular">{line.date}</td><td className="px-2 py-1.5">{line.project}</td><td className="px-2 py-1.5 text-right tabular">{line.hours}</td><td className="px-2 py-1.5 text-right tabular">{(line.hours * invoice.rate).toLocaleString('sv-SE', { minimumFractionDigits: 2 })} {invoice.currency}</td></tr>)}</tbody><tfoot><tr className="font-bold text-navy"><td className="px-2 py-2" colSpan={2}>Total</td><td className="px-2 py-2 text-right tabular">{invoice.hours} h</td><td className="px-2 py-2 text-right tabular">{invoice.amount.toLocaleString('sv-SE', { minimumFractionDigits: 2 })} {invoice.currency}</td></tr></tfoot></table></div><div className="text-xs text-slate-500">Remaining this period: {invoice.remaining_hours} h / {invoice.remaining_amount.toLocaleString('sv-SE', { minimumFractionDigits: 2 })} {invoice.currency}</div></Modal>}
      {confirmOpen && <ConfirmDialog title="Submit for approval?" confirmLabel="Confirm submit" message={`Reported: ${fmtHm(reported)} = ${fmtMoney(reportedAmount, currency)}. Once submitted, this period is locked and hours cannot be changed.`} onCancel={() => setConfirmOpen(false)} onConfirm={submit} />}
    </div>
  );
}
