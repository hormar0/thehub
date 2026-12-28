import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { inputCls } from './ui';
import { Modal, FormField, useToast } from './Dialog';

export default function UserSelect({ value, onChange, labelFilter, showAllToggle, onlyTimeReporters, className }: {
  value: string; onChange: (v: string) => void; labelFilter?: string[]; showAllToggle?: boolean; onlyTimeReporters?: boolean; className?: string;
}) {
  const toast = useToast();
  const [users, setUsers] = useState<any[]>([]);
  const [showAll, setShowAll] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [nu, setNu] = useState({ username: '', name: '', email: '', labels: '' });
  const load = () => api<any[]>('/users').then(setUsers).catch(() => {});
  useEffect(() => { load(); }, []);
  let filtered = users;
  if (onlyTimeReporters) filtered = filtered.filter(u => u.can_time_report);
  if (labelFilter && !showAll) filtered = filtered.filter(u => (u.labels || '').toLowerCase().split(',').some((l: string) => labelFilter.includes(l.trim().toLowerCase())));
  const legacy = value && !users.some(u => u.username === value) ? [value] : [];
  return (
    <div className={className}>
      <div className="flex items-center gap-1.5">
        <select value={value} onChange={e => onChange(e.target.value)} className={inputCls + ' w-full py-1.5 text-xs'}>
          <option value="">— none —</option>
          {filtered.map(u => <option key={u.username} value={u.username}>{u.name || u.username} ({u.username})</option>)}
          {legacy.map(v => <option key={v} value={v}>{v} (legacy)</option>)}
        </select>
        <button type="button" onClick={() => setShowNew(true)} title="+ New User" className="btn-glass shrink-0 px-2 py-1.5 text-[10px] font-bold">+ New</button>
      </div>
      {labelFilter && showAllToggle && (
        <label className="mt-1 flex items-center gap-1 text-[10px] font-semibold text-slate-500">
          <input type="checkbox" checked={showAll} onChange={e => setShowAll(e.target.checked)} /> Show all users
        </label>
      )}
      {showNew && (
        <Modal title="+ New User" onClose={() => setShowNew(false)} footer={<>
          <button onClick={() => setShowNew(false)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">Cancel</button>
          <button onClick={async () => {
            await api('/users/add', 'POST', nu);
            setShowNew(false); toast.push('success', 'User created ✓');
            await load(); onChange(nu.username);
          }} disabled={!nu.username || !nu.name} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40">Save</button>
        </>}>
          <FormField label="Username *"><input autoFocus value={nu.username} onChange={e => setNu({ ...nu, username: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'} /></FormField>
          <FormField label="Full Name *"><input value={nu.name} onChange={e => setNu({ ...nu, name: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'} /></FormField>
          <FormField label="Email"><input type="email" value={nu.email} onChange={e => setNu({ ...nu, email: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'} /></FormField>
          <FormField label="Labels (comma-separated, e.g. program management,psg)"><input value={nu.labels} onChange={e => setNu({ ...nu, labels: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'} /></FormField>
        </Modal>
      )}
    </div>
  );
}
