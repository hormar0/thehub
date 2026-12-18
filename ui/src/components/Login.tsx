import { useState } from 'react';
import { api, setToken } from '../lib/api';
import { Card, inputCls } from './ui';

export default function Login({ onLogin }: { onLogin: () => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true); setErr('');
    try {
      const r = await api<any>('/login', 'POST', { username, password });
      setToken(r.token);
      onLogin();
    } catch (e) {
      setErr('Invalid username or password');
    } finally { setBusy(false); }
  };
  return (
    <div className="flex h-full items-center justify-center bg-canvas">
      <Card className="w-full max-w-sm p-6">
        <div className="mb-4 flex items-center gap-2.5">
          <span className="flex h-[34px] w-[34px] items-center justify-center rounded-full border border-[#C5A059]/60 bg-[#C5A059]/20 text-[17px] font-bold text-[#C5A059]">H</span>
          <div>
            <div className="text-[15px] font-bold leading-tight text-navy">The Hub</div>
            <div className="text-[11px] font-medium text-champagne">The Milestone Hub</div>
          </div>
        </div>
        <div className="mb-3 text-sm font-bold text-navy">Sign in</div>
        <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Username" className={inputCls + ' mb-2 w-full py-2 text-sm'} autoFocus />
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password"
          onKeyDown={(e) => e.key === 'Enter' && submit()} className={inputCls + ' mb-2 w-full py-2 text-sm'} />
        {err && <div className="mb-2 text-xs font-semibold text-rose-600">{err}</div>}
        <button onClick={submit} disabled={busy || !username} className="w-full rounded-lg bg-navy py-2 text-sm font-semibold text-white hover:bg-navy-deep disabled:opacity-40">
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
        <div className="mt-3 text-[10px] text-slate-400">Demo: any username from Settings → users, password <span className="font-mono">hub123</span></div>
      </Card>
    </div>
  );
}
