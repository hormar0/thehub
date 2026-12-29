import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useHub } from '../store/HubContext';
import { ErrorState, inputCls } from './ui';
import { Modal, FormField, useToast } from './Dialog';

export default function CustomerSelect({ value, onChange, onCustomerChange, className }: { value: string; onChange: (value: string, customer?: any) => void; onCustomerChange?: (customer: any | null) => void; className?: string }) {
  const toast = useToast();
  const { state } = useHub();
  const [customers, setCustomers] = useState<any[]>([]);
  const [showNew, setShowNew] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [newCustomer, setNewCustomer] = useState({ name: '', country: '' });
  const canManage = state.me?.role === 'admin' || Boolean(state.me?.permissions?.can_manage_customers);
  const load = useCallback(() => api<any[]>('/customers?status=active').then(setCustomers).catch(reason => setError(String(reason))), []);
  useEffect(() => { load(); }, [load]);
  const change = (id: string) => {
    const customer = customers.find(item => item.id === id) || null;
    onChange(id, customer || undefined);
    onCustomerChange?.(customer);
  };

  const create = async (autoEnrich: boolean) => {
    if (!newCustomer.name.trim() || !newCustomer.country.trim()) return;
    setBusy(true);
    setError('');
    try {
      const result = await api<any>('/customers', 'POST', { ...newCustomer, auto_enrich: autoEnrich });
      const createdCustomer = { id: result.id, name: newCustomer.name, country: newCustomer.country };
      setShowNew(false);
      setNewCustomer({ name: '', country: '' });
      await load();
      onChange(result.id, createdCustomer);
      onCustomerChange?.(createdCustomer);
      toast.push('success', 'Customer created and selected', {
        label: 'Open Customer Card',
        onClick: () => window.dispatchEvent(new CustomEvent('hub:open-customer', { detail: { id: result.id, addPerson: false } })),
      });
    } catch (reason) { setError(String(reason)); } finally { setBusy(false); }
  };

  return (
    <div className={className}>
      <div className="flex min-w-0 items-center gap-1.5">
        <select aria-label="Customer" value={value} onChange={event => change(event.target.value)} className={inputCls + ' w-full min-w-0 py-1.5 text-xs'}><option value="">— none —</option>{customers.map(customer => <option key={customer.id} value={customer.id}>{customer.name}</option>)}</select>
        {canManage && <button type="button" onClick={() => { setError(''); setShowNew(true); }} aria-label="New customer" title="New customer" className="btn-glass shrink-0 px-2 py-1.5 text-[10px] font-bold">+ New Customer</button>}
      </div>
      {error && <div className="mt-1"><ErrorState message={error} /></div>}
      {showNew && <Modal title="+ Add New Customer" subtitle="Start with the essentials, then enrich the full Customer Card." onClose={() => setShowNew(false)} footer={<><button type="button" disabled={busy || !newCustomer.name.trim() || !newCustomer.country.trim()} onClick={() => create(false)} className="text-xs font-semibold text-slate-500 underline disabled:opacity-40">Skip enrichment & create</button><span className="flex-1" /><button type="button" onClick={() => create(true)} disabled={busy || !newCustomer.name.trim() || !newCustomer.country.trim()} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40">{busy ? 'Creating…' : 'Enrich & Next →'}</button></>}>
        <FormField label="Customer Name *"><input autoFocus required value={newCustomer.name} onChange={event => setNewCustomer({ ...newCustomer, name: event.target.value })} className={inputCls + ' py-1.5 text-xs'} /></FormField>
        <FormField label="Country *"><input required value={newCustomer.country} onChange={event => setNewCustomer({ ...newCustomer, country: event.target.value })} className={inputCls + ' py-1.5 text-xs'} /></FormField>
      </Modal>}
    </div>
  );
}
