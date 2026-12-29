import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { Card, ErrorState, LoadingState, inputCls } from '../ui';
import { useToast } from '../Dialog';

const KEYS = ['smtp_host', 'smtp_port', 'smtp_user', 'smtp_password', 'smtp_from', 'smtp_tls'];
const MASK = '••••••••';

export default function MailSettings() {
  const toast = useToast();
  const [values, setValues] = useState<Record<string, string> | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<any>('/settings').then(settings => {
      const next: Record<string, string> = { smtp_port: '587', smtp_tls: '1' };
      (settings.program_settings || []).forEach((item: any) => { if (KEYS.includes(item.key)) next[item.key] = item.value; });
      setValues(next);
    }).catch(reason => setError(String(reason)));
  }, []);
  const save = async () => {
    if (!values) return;
    setBusy(true);
    setError('');
    try {
      for (const key of KEYS) {
        const value = values[key] || '';
        if (key === 'smtp_password' && value === MASK) continue;
        await api('/settings/set', 'POST', { key, value });
      }
      toast.push('success', 'SMTP settings saved');
    } catch (reason) { setError(String(reason)); } finally { setBusy(false); }
  };
  const test = async () => {
    if (!values) return;
    setBusy(true);
    setError('');
    try {
      const result = await api<any>('/mail/test', 'POST', { to: values.smtp_from || 'test@localhost' });
      toast.push('success', `Test mail accepted via ${result.via === 'smtp' ? 'SMTP' : 'local outbox'}`);
    } catch (reason) { setError(String(reason)); } finally { setBusy(false); }
  };
  if (!values) return error ? <ErrorState message={error} /> : <LoadingState />;
  const update = (key: string, value: string) => setValues({ ...values, [key]: value });
  return (
    <Card className="p-4">
      <div className="mb-1 text-sm font-bold text-navy">Mail SMTP</div><p className="mb-3 text-[11px] text-slate-500">Used for password resets and invoice-basis email. Leave the masked password unchanged to keep the existing secret.</p>
      {error && <div className="mb-3"><ErrorState message={error} /></div>}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="text-[11px] font-semibold text-slate-500">SMTP host<input aria-label="SMTP host" value={values.smtp_host || ''} onChange={event => update('smtp_host', event.target.value)} className={inputCls + ' mt-1 py-1.5 text-xs'} /></label>
        <label className="text-[11px] font-semibold text-slate-500">Port<input aria-label="SMTP port" type="number" value={values.smtp_port || ''} onChange={event => update('smtp_port', event.target.value)} className={inputCls + ' mt-1 py-1.5 text-xs'} /></label>
        <label className="text-[11px] font-semibold text-slate-500">Username<input aria-label="SMTP username" autoComplete="off" value={values.smtp_user || ''} onChange={event => update('smtp_user', event.target.value)} className={inputCls + ' mt-1 py-1.5 text-xs'} /></label>
        <label className="text-[11px] font-semibold text-slate-500">Password<input aria-label="SMTP password" type="password" autoComplete="new-password" value={values.smtp_password || ''} onChange={event => update('smtp_password', event.target.value)} className={inputCls + ' mt-1 py-1.5 text-xs'} /></label>
        <label className="text-[11px] font-semibold text-slate-500">From address<input aria-label="SMTP from address" type="email" value={values.smtp_from || ''} onChange={event => update('smtp_from', event.target.value)} className={inputCls + ' mt-1 py-1.5 text-xs'} /></label>
        <label className="text-[11px] font-semibold text-slate-500">Security<select aria-label="SMTP security" value={values.smtp_tls || '1'} onChange={event => update('smtp_tls', event.target.value)} className={inputCls + ' mt-1 py-1.5 text-xs'}><option value="1">STARTTLS (587)</option><option value="0">SSL (465)</option></select></label>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2"><button type="button" disabled={busy} onClick={save} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40">Save</button><button type="button" disabled={busy} onClick={test} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 disabled:opacity-40">Send test mail</button></div>
      <p className="mt-2 text-[10px] text-slate-500">Without an SMTP host, messages are written to the local mail outbox.</p>
    </Card>
  );
}
