import { useRef, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { api, setToken } from '../lib/api';
import { Card, inputCls } from './ui';

export default function Login({ onLogin }: { onLogin: () => void }) {
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [tempPw, setTempPw] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [username, setUsername] = useState('');
  const userRef = useRef<HTMLInputElement>(null);
  const passRef = useRef<HTMLInputElement>(null);
  const [password, setPassword] = useState('');
  const readCreds = () => ({ u: userRef.current?.value ?? username, p: passRef.current?.value ?? password });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true); setErr('');
    try {
      if (mode === 'login') {
        const { u, p } = readCreds();
        const r = await api<any>('/login', 'POST', { username: u, password: p });
        setToken(r.token); onLogin();
      } else if (mode === 'register') {
        const r = await api<any>('/register', 'POST', { username, password, name, email });
        setToken(r.token); onLogin();
      } else {
        const r = await api<any>('/forgot', 'POST', { username: userRef.current?.value ?? username });
        setTempPw(r.message);
      }
    } catch (e) {
      setErr(String(e).replace(/^Error: /, ''));
    } finally { setBusy(false); }
  };
  return (
    <div className="flex h-full items-center justify-center bg-transparent">
      <Card className="w-full max-w-sm p-6">
        <div className="mb-4 flex items-center gap-2.5">
          <span className="flex h-[34px] w-[34px] items-center justify-center rounded-full border border-[#C5A059]/60 bg-[#C5A059]/20 text-[17px] font-bold text-[#C5A059]">H</span>
          <div>
            <div className="text-[15px] font-bold leading-tight text-navy">The Hub</div>
            <div className="text-[11px] font-medium text-champagne">The Milestone Hub</div>
          </div>
        </div>
        <form onSubmit={(e) => { e.preventDefault(); submit(); }} autoComplete="on">
        <div className="mb-3 flex items-center">
        <div className="text-sm font-bold text-navy">{mode === 'login' ? 'Sign in' : mode === 'register' ? 'Create account' : 'Forgot password'}</div>
        <span className="flex-1" />
        {mode !== 'login' && <button onClick={() => { setMode('login'); setErr(''); setTempPw(''); }} className="text-[11px] font-semibold text-blue-600 hover:underline">← Back to sign in</button>}
      </div>
        {mode === 'register' && <input value={name} onChange={(e) => setName(e.target.value)} name="name" autoComplete="name" placeholder="Full name" className={inputCls + ' mb-2 w-full py-2 text-sm'} autoFocus />}
        {mode === 'register' && <input value={email} onChange={(e) => setEmail(e.target.value)} name="email" type="email" autoComplete="email" placeholder="Email" className={inputCls + ' mb-2 w-full py-2 text-sm'} />}
        <input value={username} onChange={(e) => setUsername(e.target.value)} onInput={(e) => setUsername((e.target as HTMLInputElement).value)} onPaste={(e) => setUsername((e.target as HTMLInputElement).value + e.clipboardData.getData('text'))} ref={userRef} name="username" autoComplete="username" placeholder="Username" className={inputCls + ' mb-2 w-full py-2 text-sm'} autoFocus={mode !== 'register'} />
        {mode !== 'forgot' && (
          <div className="relative mb-2">
            <input type={showPw ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} onInput={(e) => setPassword((e.target as HTMLInputElement).value)} onPaste={(e) => setPassword((e.target as HTMLInputElement).value + e.clipboardData.getData('text'))} placeholder="Password" ref={passRef} name="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              onKeyDown={(e) => e.key === 'Enter' && submit()} className={inputCls + ' w-full py-2 pr-9 text-sm'} />
            <button type="button" onClick={() => setShowPw(!showPw)} aria-label="Show password"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600">
              {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
        )}
        {mode === 'forgot' && !tempPw && <div className="mb-2 text-[11px] text-slate-500">Enter your username — a new temporary password will be issued.</div>}
        {tempPw && <div className="mb-2 rounded bg-emerald-50 px-2 py-1.5 text-[11px] font-semibold text-emerald-700">{tempPw} — the reset link is in the mail (demo: app/mail_outbox.log).</div>}
        {err && <div className="mb-2 text-xs font-semibold text-rose-600">{err}</div>}
        <button type="submit" onClick={submit} disabled={busy || (mode !== 'forgot' && !password)} className="w-full rounded-lg bg-navy py-2 text-sm font-semibold text-white hover:bg-navy-deep disabled:opacity-40">
          {busy ? '…' : mode === 'login' ? 'Sign in' : mode === 'register' ? 'Create account' : 'Reset password'}
        </button>
        {mode === 'login' && (
          <div className="mt-3 flex justify-between text-[11px] font-semibold">
            <button onClick={() => setMode('register')} className="text-blue-600 hover:underline">Create account</button>
            <button onClick={() => setMode('forgot')} className="text-blue-600 hover:underline">Forgot password?</button>
          </div>
        )}
        <div className="mt-3 text-[10px] text-slate-400">Demo: any username from Settings → users, password <span className="font-mono">hub123</span></div>
        </form>
      </Card>
    </div>
  );
}
