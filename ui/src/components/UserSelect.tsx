import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useHub } from '../store/HubContext';
import { ErrorState, inputCls } from './ui';
import { Modal, FormField, useToast } from './Dialog';
import EmployerSelect from './EmployerSelect';

const EMPTY_USER = { username: '', first_name: '', last_name: '', email: '', employer_company: '', employer_entity_id: '', user_type: 'consultant' };
const USER_TYPES = ['admin', 'program_manager', 'consultant', 'client_stakeholder', 'viewer'];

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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [newUser, setNewUser] = useState(EMPTY_USER);
  const load = useCallback(async () => {
    try {
      const result = await api<any[]>('/users');
      setUsers(result);
    } catch (reason) {
      setError(String(reason));
    }
  }, []);
  useEffect(() => { void load(); }, [load]);
  let filtered = users;
  if (onlyTimeReporters) filtered = filtered.filter(user => user.can_time_report);
  if (labelFilter && !showAll) filtered = filtered.filter(user => (user.labels || '').toLowerCase().split(',').some((label: string) => labelFilter.includes(label.trim().toLowerCase())));
  const legacy = value && !users.some(user => user.username === value) ? [value] : [];
  const create = async () => {
    if (!newUser.username.trim() || !newUser.first_name.trim() || !newUser.last_name.trim()) return;
    setBusy(true);
    setError('');
    try {
      const result = await api<any>('/users/add', 'POST', { username: newUser.username.trim(), first_name: newUser.first_name.trim(), last_name: newUser.last_name.trim(), email: newUser.email.trim(), employer_company: newUser.employer_company.trim(), employer_entity_id: newUser.employer_entity_id || null, user_type: newUser.user_type, invite: true });
      await load();
      onChange(result.username);
      setShowNew(false);
      setNewUser(EMPTY_USER);
      if (result.reset_email_error) toast.push('error', result.reset_email_error);
      else toast.push('success', result.reset_email_sent ? 'User created; password reset email sent' : 'User created and selected');
    } catch (reason) {
      setError(String(reason));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={className}>
      <div className="flex min-w-0 items-center gap-1.5">
        <select aria-label={ariaLabel} value={value} onChange={event => onChange(event.target.value)} className={inputCls + ' min-w-0 flex-1 py-1.5 text-xs'}>
          <option value="">— none —</option>
          {filtered.map(user => <option key={user.username} value={user.username}>{user.name || user.username} ({user.username})</option>)}
          {legacy.map(username => <option key={username} value={username}>{username} (legacy)</option>)}
        </select>
        {allowCreate && state.me?.role === 'admin' && <button type="button" onClick={() => { setError(''); setShowNew(true); }} aria-label={`New user for ${ariaLabel}`} title="New user" className="btn-glass shrink-0 px-2 py-1.5 text-[10px] font-bold">+ New User</button>}
      </div>
      {labelFilter && showAllToggle && <label className="mt-1 flex items-center gap-1 text-[10px] font-semibold text-slate-500"><input type="checkbox" checked={showAll} onChange={event => setShowAll(event.target.checked)} />Show all users</label>}
      {error && !showNew && <div className="mt-1"><ErrorState message={error} /></div>}
      {showNew && <Modal title="New user" onClose={() => setShowNew(false)} footer={<><button type="button" onClick={() => setShowNew(false)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">Cancel</button><button type="button" onClick={() => void create()} disabled={busy || !newUser.username.trim() || !newUser.first_name.trim() || !newUser.last_name.trim()} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40">{busy ? 'Creating…' : 'Create'}</button></>}>
        {error && <div className="mb-2"><ErrorState message={error} /></div>}
        <FormField label="Username *"><input autoFocus required value={newUser.username} onChange={event => setNewUser({ ...newUser, username: event.target.value })} className={inputCls + ' py-1.5 text-xs'} /></FormField>
        <div className="grid gap-3 sm:grid-cols-2"><FormField label="First Name *"><input required value={newUser.first_name} onChange={event => setNewUser({ ...newUser, first_name: event.target.value })} className={inputCls + ' py-1.5 text-xs'} /></FormField><FormField label="Last Name *"><input required value={newUser.last_name} onChange={event => setNewUser({ ...newUser, last_name: event.target.value })} className={inputCls + ' py-1.5 text-xs'} /></FormField></div>
        <FormField label="Email"><input type="email" value={newUser.email} onChange={event => setNewUser({ ...newUser, email: event.target.value })} className={inputCls + ' py-1.5 text-xs'} /></FormField>
        <FormField label="Employer / Payroll Company"><EmployerSelect company={newUser.employer_company} entityId={newUser.employer_entity_id} onChange={(company, entityId) => setNewUser({ ...newUser, employer_company: company, employer_entity_id: entityId })} /></FormField>
        <FormField label="User Type"><select value={newUser.user_type} onChange={event => setNewUser({ ...newUser, user_type: event.target.value })} className={inputCls + ' py-1.5 text-xs'}>{USER_TYPES.map(type => <option key={type} value={type}>{type}</option>)}</select></FormField>
        <p className="text-[11px] leading-5 text-slate-500">No temporary password is stored or shown. If an email is supplied, The Hub sends a single-use password reset link.</p>
      </Modal>}
    </div>
  );
}
