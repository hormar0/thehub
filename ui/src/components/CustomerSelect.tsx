import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { inputCls } from './ui';
import { Modal, FormField, useToast } from './Dialog';

export default function CustomerSelect({ value, onChange, className }: { value: string; onChange: (v: string) => void; className?: string }) {
  const toast = useToast();
  const [customers, setCustomers] = useState<any[]>([]);
  const [showNew, setShowNew] = useState(false);
  const [nc, setNc] = useState({ name: '', code: '', industry: '', country: '', primary_contact_name: '', primary_contact_email: '' });
  const load = () => api<any[]>('/customers?status=active').then(setCustomers).catch(() => {});
  useEffect(() => { load(); }, []);
  return (
    <div className={className}>
      <div className="flex items-center gap-1.5">
        <select value={value} onChange={e => onChange(e.target.value)} className={inputCls + ' w-full py-1.5 text-xs'}>
          <option value="">— none —</option>
          {customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <button type="button" onClick={() => setShowNew(true)} title="+ New Customer" className="btn-glass shrink-0 px-2 py-1.5 text-[10px] font-bold">+ New</button>
      </div>
      {showNew && (
        <Modal title="+ New Customer" onClose={() => setShowNew(false)} footer={<>
          <button onClick={() => setShowNew(false)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">Cancel</button>
          <button onClick={async () => { const r = await api<any>('/customers', 'POST', nc); setShowNew(false); toast.push('success', 'Customer created ✓'); await load(); onChange(r.id); }} disabled={!nc.name} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40">Save</button>
        </>}>
          <FormField label="Name *"><input autoFocus value={nc.name} onChange={e => setNc({ ...nc, name: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'} /></FormField>
          <div className="grid grid-cols-2 gap-2">
            <FormField label="Code"><input value={nc.code} onChange={e => setNc({ ...nc, code: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'} /></FormField>
            <FormField label="Industry"><input value={nc.industry} onChange={e => setNc({ ...nc, industry: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'} /></FormField>
            <FormField label="Country"><input value={nc.country} onChange={e => setNc({ ...nc, country: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'} /></FormField>
            <FormField label="Contact"><input value={nc.primary_contact_name} onChange={e => setNc({ ...nc, primary_contact_name: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'} /></FormField>
          </div>
          <FormField label="Contact email"><input type="email" value={nc.primary_contact_email} onChange={e => setNc({ ...nc, primary_contact_email: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'} /></FormField>
        </Modal>
      )}
    </div>
  );
}
