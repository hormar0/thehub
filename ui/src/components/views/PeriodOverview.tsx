import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { Card } from '../ui';
import { cn } from '../../utils';

const CERT_DEFAULT = "The hours submitted are the basis for the Self Billing invoice once your time report has been approved. You cannot change the reported hours for this period once it has been submitted. By submitting this time report you certify that you understand this and that all hours (standard hours & overtime / standby / travel hours) reported are correct and that you have reported the same amount of hours to the Client.";

function initials(name: string) {
  return (name || '?').split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
}
function avatarColor(name: string) {
  const hues = [210, 160, 20, 280, 120, 0, 340];
  let h = 0; for (const c of name || '?') h = (h * 31 + c.charCodeAt(0)) % 997;
  return `hsl(${hues[h % hues.length]} 60% 45%)`;
}
const fmtMoney = (n: number, cur: string) => `${n.toLocaleString('sv-SE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur}`;
const fmtHm = (h: number) => { const m = Math.round(h * 60); return `${Math.floor(m / 60)}h ${m % 60}m`; };

export default function PeriodOverview({ rep, onSubmitted }: { rep: any; onSubmitted: () => void }) {
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [entries, setEntries] = useState<any[]>([]);
  const [open, setOpen] = useState({ general: true, contacts: true });
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [attErr, setAttErr] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => {
    api<any>('/settings').then(s => {
      const m: Record<string, string> = {};
      (s.program_settings || []).forEach((x: any) => { m[x.key] = x.value; });
      setSettings(m);
    }).catch(() => {});
    api<any>('/timereport').then(d => setEntries(d.entries || [])).catch(() => {});
  }, []);
  const cur = settings.currency || 'SEK';
  const rate = parseFloat(settings.hourly_rate || '0') || 0;
  const target = parseFloat(settings.period_target_hours || '0') || 0;
  const totalBudget = parseFloat(settings.total_budget || '0') || 0;
  const inRep = entries.filter(e => e.owner === rep.owner && e.day && e.day >= rep.period_start && e.day <= rep.period_end);
  const reported = inRep.reduce((s, e) => s + e.hours, 0);
  const taskLabel = settings.task_label || settings.contact_worker || rep.owner;
  const reportedAmount = reported * rate;
  const remainingHours = Math.max(0, target - reported);
  const remainingAmount = (parseFloat(settings.opening_remaining_budget || '') || totalBudget) - reportedAmount;
  const warn = remainingHours * rate > remainingAmount + 0.01;
  const locked = rep.status !== 'draft';
  const incomplete = !settings.client_name && !settings.contract_name;

  const upload = async (f: File | undefined) => {
    setAttErr('');
    if (!f) return;
    const maxMb = parseFloat(settings.max_attachment_mb || '5') || 5;
    if (!f.name.toLowerCase().endsWith('.pdf')) { setAttErr('Only PDF files are allowed.'); return; }
    if (f.size > maxMb * 1024 * 1024) { setAttErr(`File exceeds the ${maxMb} MB limit.`); return; }
    const data = await new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.readAsDataURL(f); });
    await api('/timereports/attachment', 'POST', { id: rep.id, name: f.name, size: f.size, data });
    setMsg('Attachment uploaded ✓'); onSubmitted();
  };
  const removeAtt = async () => { await api('/timereports/attachment', 'POST', { id: rep.id, remove: true }); onSubmitted(); };
  const submit = async () => {
    await api('/timereports/status', 'POST', { id: rep.id, status: 'submitted' });
    setConfirmOpen(false); onSubmitted();
  };
  const contact = (k: string, fallback: string) => settings[k] || fallback;

  return (
    <div className="pb-28">
      {/* certification banner */}
      <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
        {settings.selfbilling_text || CERT_DEFAULT}
      </div>
      {incomplete && (
        <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
          Contract details are incomplete — <a href="#" onClick={(e) => { e.preventDefault(); window.dispatchEvent(new CustomEvent('hub:goto', { detail: 'settings' })); }} className="font-bold underline">open Settings</a> to fill in client, contract and budget.
        </div>
      )}

      {/* Task, hours & amount */}
      <Card className="mb-4 p-4">
        <div className="mb-2 truncate text-sm font-bold text-navy" title={settings.contract_name || 'Contract'}>{settings.contract_name || 'Contract'}</div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-xs">
            <thead><tr className="border-b border-slate-200 text-left text-[10px] uppercase text-slate-400">
              <th className="px-2 py-1.5">Task</th><th className="px-2 py-1.5">Reported / Remaining time</th><th className="px-2 py-1.5">Rate</th><th className="px-2 py-1.5 text-right">Reported / Remaining amount</th>
            </tr></thead>
            <tbody>
              {reported > 0 && (
                <tr className="border-b border-slate-100">
                  <td className="px-2 py-2 font-semibold">{taskLabel}</td>
                  <td className="px-2 py-2 tabular">{fmtHm(reported)}</td>
                  <td className="px-2 py-2 tabular">{rate.toFixed(2)} {cur}/h</td>
                  <td className="px-2 py-2 text-right tabular">{fmtMoney(reportedAmount, cur)}</td>
                </tr>
              )}
              <tr className="font-bold text-navy">
                <td className="px-2 py-2">Total hours</td>
                <td className="px-2 py-2 tabular">{fmtHm(reported)} / {fmtHm(remainingHours)}</td>
                <td />
                <td className={cn('px-2 py-2 text-right tabular', warn && 'text-amber-600')}>
                  {fmtMoney(reportedAmount, cur)} / {fmtMoney(remainingAmount, cur)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </Card>

      {/* attachment */}
      {settings.allow_pdf_attachment !== '0' && (
        <Card className="mb-4 p-4">
          <div className="mb-2 text-sm font-bold text-navy">Attachment</div>
          {rep.attachment_name ? (
            <div className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs">
              <span className="font-semibold">📄 {rep.attachment_name}</span>
              <span className="text-slate-400 tabular">({(rep.attachment_size / 1024).toFixed(0)} KB)</span>
              {!locked && <button onClick={removeAtt} className="ml-auto rounded border border-rose-300 px-1.5 py-0.5 text-[10px] text-rose-600">Remove</button>}
            </div>
          ) : !locked ? (
            <label className="flex cursor-pointer flex-col items-center rounded-xl border-2 border-dashed border-slate-300 px-4 py-6 text-center text-xs text-slate-500 hover:border-blue-400">
              Drop a PDF here or click to upload (max {settings.max_attachment_mb || 5} MB)
              <input type="file" accept="application/pdf" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
            </label>
          ) : <div className="text-xs text-slate-400">No attachment.</div>}
          {attErr && <div className="mt-2 text-xs font-semibold text-rose-600">{attErr}</div>}
          {msg && <div className="mt-2 text-xs font-semibold text-emerald-600">{msg}</div>}
        </Card>
      )}

      {/* general info accordion */}
      <Card className="mb-4 p-0">
        <button onClick={() => setOpen({ ...open, general: !open.general })} className="flex w-full items-center px-4 py-3 text-sm font-bold text-navy">
          General information <span className="ml-auto">{open.general ? '▾' : '▸'}</span>
        </button>
        {open.general && (
          <div className="border-t border-slate-200 px-4 py-3 text-xs">
            {[['Client', settings.client_name], ['Start date', settings.contract_start], ['End date', settings.contract_end],
              ['Contract name', settings.contract_name], ['Supplier contract ID', settings.supplier_contract_id],
              ['Total Budget', totalBudget ? fmtMoney(totalBudget, cur) : '—']].map(([k, v]) => (
              <div key={k} className="grid grid-cols-2 gap-2 border-b border-slate-100 py-1.5">
                <span className="font-semibold text-slate-500">{k}</span><span className="tabular">{v || '—'}</span>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* contacts accordion */}
      <Card className="mb-4 p-0">
        <button onClick={() => setOpen({ ...open, contacts: !open.contacts })} className="flex w-full items-center px-4 py-3 text-sm font-bold text-navy">
          Contacts <span className="ml-auto">{open.contacts ? '▾' : '▸'}</span>
        </button>
        {open.contacts && (
          <div className="border-t border-slate-200 px-4 py-3">
            {[['Worker', contact('contact_worker', rep.owner)], ['Client contact', settings.contact_client], ['Supplier contact', settings.contact_supplier], ['Time reporter', settings.contact_reporter || contact('contact_worker', rep.owner)]].map(([k, v]) => (
              <div key={k} className="flex items-center gap-2.5 border-b border-slate-100 py-2 text-xs">
                <span className="flex h-7 w-7 items-center justify-center rounded-full text-[10px] font-bold text-white" style={{ background: avatarColor(v || k) }}>{initials(v || k)}</span>
                <div><div className="font-bold">{v || '—'}</div><div className="text-[10px] text-slate-400">{k}</div></div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* sticky submit bar */}
      {locked ? (
        <div className="fixed bottom-4 left-1/2 z-40 -translate-x-1/2 rounded-2xl bg-white px-6 py-3 text-xs font-bold text-slate-600 shadow-lg">Status: {rep.status}</div>
      ) : (
        <div className="fixed bottom-4 left-1/2 z-40 w-full max-w-md -translate-x-1/2 px-4">
          <div className="rounded-2xl bg-white p-3 text-center shadow-xl">
            <button onClick={() => setConfirmOpen(true)} className="w-full rounded-xl bg-navy py-2.5 text-sm font-bold text-white">Submit for approval</button>
          </div>
        </div>
      )}

      {confirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setConfirmOpen(false)}>
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl" onClick={e => e.stopPropagation()}>
            <div className="mb-2 text-sm font-bold text-navy">Submit for approval?</div>
            <div className="mb-3 text-xs text-slate-600">
              Reported: <b>{fmtHm(reported)}</b> = <b>{fmtMoney(reportedAmount, cur)}</b>.<br />
              Once submitted, this period is locked and hours cannot be changed.
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setConfirmOpen(false)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">Cancel</button>
              <button onClick={submit} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white">Confirm submit</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
