import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { Card, inputCls } from '../ui';

const KEYS = ['smtp_host', 'smtp_port', 'smtp_user', 'smtp_password', 'smtp_from', 'smtp_tls'];

export default function MailSettings() {
  const [v, setV] = useState<Record<string, string>>({ smtp_port: '587', smtp_tls: '1' });
  const [msg, setMsg] = useState('');
  useEffect(() => {
    api<any>('/settings').then(s => {
      const st = s.program_settings || [];
      const m: Record<string, string> = { smtp_port: '587', smtp_tls: '1' };
      st.forEach((x: any) => { if (KEYS.includes(x.key)) m[x.key] = x.value; });
      setV(m);
    }).catch(() => {});
  }, []);
  const save = async () => {
    for (const k of KEYS) await api('/settings/set', 'POST', { key: k, value: v[k] || '' });
    setMsg('SMTP settings saved ✓');
  };
  const test = async () => {
    const r = await api<any>('/mail/test', 'POST', { to: v.smtp_from || 'test@localhost' });
    setMsg(`Test mail sent via ${r.via === 'smtp' ? 'SMTP ✓' : 'outbox (configure SMTP first)'}`);
  };
  return (
    <Card className="mb-4 p-4">
      <div className="mb-2 text-sm font-bold text-navy">SMTP (email for password reset)</div>
      <div className="grid grid-cols-2 gap-2">
        <input placeholder="SMTP host (e.g. smtp.gmail.com)" value={v.smtp_host || ''} onChange={e => setV({ ...v, smtp_host: e.target.value })} className={inputCls + ' py-1.5 text-xs'} />
        <input placeholder="Port (587)" value={v.smtp_port || ''} onChange={e => setV({ ...v, smtp_port: e.target.value })} className={inputCls + ' py-1.5 text-xs'} />
        <input placeholder="Username" value={v.smtp_user || ''} onChange={e => setV({ ...v, smtp_user: e.target.value })} className={inputCls + ' py-1.5 text-xs'} />
        <input type="password" placeholder="Password / app password" value={v.smtp_password || ''} onChange={e => setV({ ...v, smtp_password: e.target.value })} className={inputCls + ' py-1.5 text-xs'} />
        <input placeholder="From address" value={v.smtp_from || ''} onChange={e => setV({ ...v, smtp_from: e.target.value })} className={inputCls + ' py-1.5 text-xs'} />
        <select value={v.smtp_tls || '1'} onChange={e => setV({ ...v, smtp_tls: e.target.value })} className={inputCls + ' py-1.5 text-xs'}>
          <option value="1">STARTTLS (587)</option><option value="0">SSL (465)</option>
        </select>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <button onClick={save} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white">Save</button>
        <button onClick={test} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">Send test mail</button>
        {msg && <span className="text-[11px] font-semibold text-emerald-600">{msg}</span>}
      </div>
      <div className="mt-1 text-[10px] text-slate-400">If no SMTP host is set, mail is written to app/mail_outbox.log instead.</div>
    </Card>
  );
}
