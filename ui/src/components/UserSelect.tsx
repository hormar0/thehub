import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useHub } from '../store/HubContext';
import { ErrorState, inputCls } from './ui';
import { Modal, FormField, useToast } from './Dialog';

export default function UserSelect({ value, onChange, labelFilter, showAllToggle, onlyTimeReporters, className, ariaLabel = 'User', allowCreate = true }: {
  value: string;
  onChange: (value: string) => void;
  labelFilter?: string[];
  showAllToggle?: boolean;
  onlyTimeReporters?: boolean;
  className?: string;
  ariaLabel?: string;
  allowCreate?: boolean;
}) {
  const toast = useToast();
  const { state } = useHub();
  const [users, setUsers] = useState<any[]>([]);
  const [showAll, setShowAll] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [error, setError] = useState('');
  const [newUser, setNewUser] = useState({ username: '', name: '', email: '', password: '', labels: '' });
  const load = useCallback(() => api<any[]>('/users').then(setUsers).catch(reason => setError(String(reason))), []);
  useEffect(() => { load(); }, [load]);
  let filtered = users;
  if (onlyTimeReporters) filtered = filtered.filter(user => user.can_time_report);
  if (labelFilter && !showAll) filtered = filtered.filter(user => (user.labels || '').toLowerCase().split(',').some((label: string) => labelFilter.includes(label.trim().toLowerCase())));
  const legacy = value && !users.some(user => user.username === value) ? [value] : [];
  const create = async () => {
    try {
      await api('/users/add', 'POST', newUser);
      setShowNew(false);
      toast.push('success', 'User created');
      await load();
      onChange(newUser.username);
      setNewUser({ username: '', name: '', email: '', password: '', labels: '' });
    } catch (reason) { setError(String(reason)); }
  };
  return (
    <div className={className}>
      <div className="flex items-center gap-1.5">
        <select aria-label={ariaLabel} value={value} onChange={event => onChange(event.target.value)} className={inputCls + ' w-full py-1.5 text-xs'}>
          <option value="">— none —</option>
          {filtered.map(user => <option key={user.username} value={user.username}>{user.name || user.username} ({user.username})</option>)}
          {legacy.map(username => <option key={username} value={username}>{username} (legacy)</option>)}
        </select>
        {allowCreate && state.me?.role === 'admin' && <button type="button" onClick={() => setShowNew(true)} aria-label={`New user for ${ariaLabel}`} title="New user" className="btn-glass shrink-0 px-2 py-1.5 text-[10px] font-bold">+ New</button>}
      </div>
      {labelFilter && showAllToggle && <label className="mt-1 flex items-center gap-1 text-[10px] font-semibold text-slate-500"><input type="checkbox" checked={showAll} onChange={event => setShowAll(event.target.checked)} />Show all users</label>}
      {error && <div className="mt-1"><ErrorState message={error} /></div>}
      {showNew && <Modal title="New user" onClose={() => setShowNew(false)} footer={<><button type="button" onClick={() => setShowNew(false)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">Cancel</button><button type="button" onClick={create} disabled={!newUser.username || !newUser.name || newUser.password.length < 4} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40">Save</button></>}>
        <FormField label="Username *"><input autoFocus value={newUser.username} onChange={event => setNewUser({ ...newUser, username: event.target.value })} className={inputCls + ' py-1.5 text-xs'} /></FormField>
        <FormField label="Full name *"><input value={newUser.name} onChange={event => setNewUser({ ...newUser, name: event.target.value })} className={inputCls + ' py-1.5 text-xs'} /></FormField>
        <FormField label="Email"><input type="email" value={newUser.email} onChange={event => setNewUser({ ...newUser, email: event.target.value })} className={inputCls + ' py-1.5 text-xs'} /></FormField>
        <FormField label="Temporary password *"><input type="password" value={newUser.password} onChange={event => setNewUser({ ...newUser, password: event.target.value })} className={inputCls + ' py-1.5 text-xs'} /></FormField>
        <FormField label="Labels (comma-separated)"><input value={newUser.labels} onChange={event => setNewUser({ ...newUser, labels: event.target.value })} className={inputCls + ' py-1.5 text-xs'} /></FormField>
      </Modal>}
    </div>
  );
}
