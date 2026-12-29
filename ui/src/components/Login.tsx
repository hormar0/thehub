import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { api, setToken } from '../lib/api';
import { Card, inputCls } from './ui';

export default function Login({ onLogin }: { onLogin: () => void }) {
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const changeMode = (next: typeof mode) => {
    setMode(next);
    setError('');
    setMessage('');
    setPassword('');
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (mode === 'forgot') {
        const result = await api<any>('/forgot', 'POST', { username });
        setMessage(result.message);
      } else {
        const path = mode === 'login' ? '/login' : '/register';
        const body = mode === 'login' ? { username, password } : { username, password, name, email };
        const result = await api<any>(path, 'POST', body);
        setToken(result.token);
        onLogin();
      }
    } catch (reason) {
      setError(String(reason).replace(/^Error: /, ''));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-dvh w-full items-center justify-center overflow-y-auto bg-transparent p-4">
      <Card className="w-full max-w-sm p-6">
        <div className="mb-4 flex items-center gap-2.5">
          <span className="flex h-[34px] w-[34px] items-center justify-center rounded-full border border-[#C5A059]/60 bg-[#C5A059]/20 text-[17px] font-bold text-[#C5A059]">H</span>
          <div><div className="text-[15px] font-bold leading-tight text-navy">The Hub</div><div className="text-[11px] font-medium text-slate-500">The Milestone Hub</div></div>
        </div>
        <form onSubmit={submit} autoComplete="on">
          <div className="mb-3 flex items-center gap-2">
            <div className="text-sm font-bold text-navy">{mode === 'login' ? 'Sign in' : mode === 'register' ? 'Create account' : 'Forgot password'}</div>
            <span className="flex-1" />
            {mode !== 'login' && <button type="button" onClick={() => changeMode('login')} className="rounded text-[11px] font-semibold text-blue-600 hover:underline">← Back to sign in</button>}
          </div>
          {mode === 'register' && <input aria-label="Full name" required value={name} onChange={event => setName(event.target.value)} name="name" autoComplete="name" placeholder="Full name" className={inputCls + ' mb-2 py-2 text-sm'} autoFocus />}
          {mode === 'register' && <input aria-label="Email" value={email} onChange={event => setEmail(event.target.value)} name="email" type="email" autoComplete="email" placeholder="Email" className={inputCls + ' mb-2 py-2 text-sm'} />}
          <input aria-label="Username" required value={username} onChange={event => setUsername(event.target.value)} name="username" autoComplete="username" placeholder="Username" className={inputCls + ' mb-2 py-2 text-sm'} autoFocus={mode !== 'register'} />
          {mode !== 'forgot' && (
            <div className="relative mb-2">
              <input aria-label="Password" required minLength={4} type={showPassword ? 'text' : 'password'} value={password} onChange={event => setPassword(event.target.value)} placeholder="Password" name="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} className={inputCls + ' py-2 pr-10 text-sm'} />
              <button type="button" onClick={() => setShowPassword(current => !current)} aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword} className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-600">
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          )}
          {mode === 'forgot' && !message && <div className="mb-2 text-[11px] text-slate-500">Enter your username. If the account exists, a reset link will be sent.</div>}
          {message && <div role="status" className="mb-2 rounded-lg bg-emerald-50 px-2 py-1.5 text-[11px] font-semibold text-emerald-700">{message}</div>}
          {error && <div role="alert" className="mb-2 text-xs font-semibold text-rose-600">{error}</div>}
          <button type="submit" disabled={busy || !username || (mode !== 'forgot' && !password)} className="w-full rounded-lg bg-navy py-2 text-sm font-semibold text-white hover:bg-navy-deep disabled:opacity-40">
            {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : mode === 'register' ? 'Create account' : 'Send reset link'}
          </button>
          {mode === 'login' && <div className="mt-3 flex justify-between text-[11px] font-semibold"><button type="button" onClick={() => changeMode('register')} className="rounded text-blue-600 hover:underline">Create account</button><button type="button" onClick={() => changeMode('forgot')} className="rounded text-blue-600 hover:underline">Forgot password?</button></div>}
        </form>
      </Card>
    </div>
  );
}
