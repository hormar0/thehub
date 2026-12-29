import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useHub } from '../store/HubContext';
import { ErrorState, inputCls } from './ui';
import { Modal, FormField, useToast } from './Dialog';
import UserSelect from './UserSelect';

export default function CustomerSelect({ value, onChange, className }: { value: string; onChange: (value: string) => void; className?: string }) {
  const toast = useToast();
  const { state } = useHub();
  const [customers, setCustomers] = useState<any[]>([]);
  const [showNew, setShowNew] = useState(false);
  const [error, setError] = useState('');
  const [newCustomer, setNewCustomer] = useState({ name: '', code: '', industry: '', country: '', primary_contact_name: '', primary_contact_email: '' });
  const load = useCallback(() => api<any[]>('/customers?status=active').then(setCustomers).catch(reason => setError(String(reason))), []);
  useEffect(() => { load(); }, [load]);
  const create = async () => {
    try {
      const result = await api<any>('/customers', 'POST', newCustomer);
      setShowNew(false);
      toast.push('success', 'Customer created');
      await load();
      onChange(result.id);
    } catch (reason) { setError(String(reason)); }
  };
  return (
    <div className={className}>
      <div className="flex items-center gap-1.5">
        <select aria-label="Customer" value={value} onChange={event => onChange(event.target.value)} className={inputCls + ' w-full py-1.5 text-xs'}><option value="">— none —</option>{customers.map(customer => <option key={customer.id} value={customer.id}>{customer.name}</option>)}</select>
        {state.me?.role === 'admin' && <button type="button" onClick={() => setShowNew(true)} aria-label="New customer" title="New customer" className="btn-glass shrink-0 px-2 py-1.5 text-[10px] font-bold">+ New</button>}
      </div>
      {error && <div className="mt-1"><ErrorState message={error} /></div>}
      {showNew && <Modal title="New customer" onClose={() => setShowNew(false)} footer={<><button type="button" onClick={() => setShowNew(false)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">Cancel</button><button type="button" onClick={create} disabled={!newCustomer.name} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40">Save</button></>}>
        <FormField label="Name *"><input autoFocus value={newCustomer.name} onChange={event => setNewCustomer({ ...newCustomer, name: event.target.value })} className={inputCls + ' py-1.5 text-xs'} /></FormField>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2"><FormField label="Code"><input value={newCustomer.code} onChange={event => setNewCustomer({ ...newCustomer, code: event.target.value })} className={inputCls + ' py-1.5 text-xs'} /></FormField><FormField label="Industry"><input value={newCustomer.industry} onChange={event => setNewCustomer({ ...newCustomer, industry: event.target.value })} className={inputCls + ' py-1.5 text-xs'} /></FormField><FormField label="Country"><input value={newCustomer.country} onChange={event => setNewCustomer({ ...newCustomer, country: event.target.value })} className={inputCls + ' py-1.5 text-xs'} /></FormField><FormField label="Contact"><UserSelect value={newCustomer.primary_contact_name} onChange={contact => setNewCustomer({ ...newCustomer, primary_contact_name: contact })} /></FormField></div>
        <FormField label="Contact email"><input type="email" value={newCustomer.primary_contact_email} onChange={event => setNewCustomer({ ...newCustomer, primary_contact_email: event.target.value })} className={inputCls + ' py-1.5 text-xs'} /></FormField>
      </Modal>}
    </div>
  );
}
