import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { Card, inputCls } from '../ui';

const FIELDS: Array<[string, string, string]> = [
  ['client_name', 'Client Name', 'text'],
  ['contract_name', 'Contract Name', 'text'],
  ['supplier_contract_id', 'Supplier Contract ID', 'text'],
  ['contract_start', 'Contract Start Date', 'date'],
  ['contract_end', 'Contract End Date', 'date'],
  ['currency', 'Currency (SEK/EUR/USD)', 'text'],
  ['total_budget', 'Total Contract Budget / Value', 'number'],
  ['opening_remaining_budget', 'Opening Remaining Budget (optional override)', 'number'],
  ['hourly_rate', 'Default Hourly Rate', 'number'],
  ['task_label', 'Default Task / Consultant Label', 'text'],
  ['period_target_hours', 'Default Period Target Hours', 'number'],
  ['rate_overtime', 'Overtime rate (optional)', 'number'],
  ['rate_standby', 'Standby rate (optional)', 'number'],
  ['rate_travel', 'Travel rate (optional)', 'number'],
  ['contact_worker', 'Worker contact (name)', 'text'],
  ['contact_client', 'Client contact (name)', 'text'],
  ['contact_supplier', 'Supplier contact (name)', 'text'],
  ['contact_reporter', 'Time reporter (name; blank = same as worker)', 'text'],
  ['selfbilling_text', 'Self-Billing / Certification Notice Text', 'textarea'],
  ['allow_pdf_attachment', 'Allow PDF attachment upload (1/0)', 'text'],
  ['max_attachment_mb', 'Max attachment size (MB)', 'number'],
];

export default function ContractSettings() {
  const [v, setV] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState('');
  useEffect(() => {
    api<any>('/settings').then(s => {
      const m: Record<string, string> = { allow_pdf_attachment: '1', max_attachment_mb: '5', currency: 'SEK', hourly_rate: '1200.00', period_target_hours: '203' };
      (s.program_settings || []).forEach((x: any) => { if (FIELDS.some(f => f[0] === x.key)) m[x.key] = x.value; });
      setV(m);
    }).catch(() => {});
  }, []);
  const save = async () => {
    for (const [k] of FIELDS) await api('/settings/set', 'POST', { key: k, value: v[k] || '' });
    setMsg('Saved ✓');
  };
  return (
    <Card className="mb-4 p-4">
      <div className="mb-3 text-sm font-bold text-navy">Contract & billing configuration</div>
      <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
        {FIELDS.map(([k, label, type]) => (
          <label key={k} className="block">
            <span className="text-[11px] font-semibold text-slate-500">{label}</span>
            {type === 'textarea' ? (
              <textarea value={v[k] || ''} onChange={e => setV({ ...v, [k]: e.target.value })} rows={4} className={inputCls + ' w-full py-1.5 text-xs'} />
            ) : (
              <input type={type} step={type === 'number' ? 'any' : undefined} value={v[k] || ''} onChange={e => setV({ ...v, [k]: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'} />
            )}
          </label>
        ))}
      </div>
      <div className="mt-3 flex items-center gap-2">
        <button onClick={save} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white">Save</button>
        {msg && <span className="text-[11px] font-semibold text-emerald-600">{msg}</span>}
      </div>
    </Card>
  );
}
