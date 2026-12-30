import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../lib/api';
import { useHub } from '../store/HubContext';
import { ErrorState, inputCls } from './ui';
import { FormField, Modal, useToast } from './Dialog';

export type IndustryItem = {
  id: string;
  name: string;
  sort_order: number;
  active: number;
  usage_count: number;
};

const errorText = (reason: unknown) => reason instanceof ApiError ? String(reason.data?.error || reason.message) : String(reason);

export default function IndustrySelect({ value, onChange, className, ariaLabel = 'Industry', disabled = false }: {
  value: string;
  onChange: (value: string) => void;
  className?: string;
  ariaLabel?: string;
  disabled?: boolean;
}) {
  const toast = useToast();
  const { state } = useHub();
  const [items, setItems] = useState<IndustryItem[]>([]);
  const [error, setError] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const result = await api<{ items: IndustryItem[] }>('/industries');
      setItems(result.items.filter(item => Boolean(item.active)));
      setError('');
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const refresh = () => { void load(); };
    window.addEventListener('hub:industries-changed', refresh);
    return () => window.removeEventListener('hub:industries-changed', refresh);
  }, [load]);

  const create = async () => {
    const name = newName.trim();
    if (!name) return;
    setBusy(true);
    setError('');
    try {
      const result = await api<{ item: IndustryItem }>('/industries', 'POST', { name, active: 1 });
      await load();
      window.dispatchEvent(new Event('hub:industries-changed'));
      onChange(result.item.name);
      setNewName('');
      setShowNew(false);
      toast.push('success', 'Industry added and selected');
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };

  const legacy = value && !items.some(item => item.name === value);
  return (
    <div className={className}>
      <div className="flex min-w-0 items-center gap-1.5">
        <select aria-label={ariaLabel} aria-busy={loading} disabled={disabled} value={value} onChange={event => onChange(event.target.value)} className={inputCls + ' input-glass min-w-0 flex-1 rounded-xl py-1.5 text-xs'}>
          <option value="">— Select industry —</option>
          {items.map(item => <option key={item.id} value={item.name}>{item.name}</option>)}
          {legacy && <option value={value}>{value} (not in list)</option>}
        </select>
        {state.me?.role === 'admin' && <button type="button" disabled={disabled} onClick={() => { setError(''); setShowNew(true); }} aria-label="Add industry" title="Add industry" className="btn-glass shrink-0 rounded-xl px-2 py-1.5 text-[10px] font-bold disabled:opacity-40">+ Add</button>}
      </div>
      {error && !showNew && <div className="mt-1"><ErrorState message={error} /></div>}
      {showNew && <Modal title="Add Industry" onClose={() => setShowNew(false)} footer={<><button type="button" onClick={() => setShowNew(false)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">Cancel</button><button type="button" onClick={() => void create()} disabled={busy || !newName.trim()} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40">{busy ? 'Adding…' : 'Add Industry'}</button></>}>
        {error && <div className="mb-3"><ErrorState message={error} /></div>}
        <FormField label="Industry name *"><input autoFocus required value={newName} onChange={event => setNewName(event.target.value)} className={inputCls + ' input-glass rounded-xl py-1.5 text-xs'} /></FormField>
      </Modal>}
    </div>
  );
}
