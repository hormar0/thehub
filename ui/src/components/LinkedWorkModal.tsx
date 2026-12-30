import { useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '../lib/api';
import { useHub } from '../store/HubContext';
import { EmptyState, ErrorState, inputCls } from './ui';
import { FormField, Modal, useToast } from './Dialog';
import UserSelect from './UserSelect';

export type LinkedWorkKind = 'contract' | 'program' | 'entity' | 'time_report';

const LABELS: Record<LinkedWorkKind, { singular: string; plural: string }> = {
  contract: { singular: 'Contract', plural: 'Contracts' },
  program: { singular: 'Program', plural: 'Programs' },
  entity: { singular: 'Entity', plural: 'Entities' },
  time_report: { singular: 'Time Report', plural: 'Time Reporting' },
};

const errorText = (reason: unknown) => reason instanceof ApiError ? String(reason.data?.error || reason.message) : String(reason);
const inputClass = inputCls + ' py-1.5 text-xs';

function monthPeriod(value: string) {
  if (!/^\d{4}-\d{2}$/.test(value)) return { period_start: '', period_end: '' };
  const [year, month] = value.split('-').map(Number);
  const end = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { period_start: `${value}-01`, period_end: `${value}-${String(end).padStart(2, '0')}` };
}

export default function LinkedWorkModal({ customer, kind, initialMode = 'create', onClose, onSaved }: {
  customer: any;
  kind: LinkedWorkKind;
  initialMode?: 'create' | 'link';
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const toast = useToast();
  const { state } = useHub();
  const [mode, setMode] = useState<'create' | 'link'>(initialMode);
  const [options, setOptions] = useState<any | null>(null);
  const [form, setForm] = useState<any>({});
  const [selectedId, setSelectedId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const labels = LABELS[kind];
  const now = new Date();
  const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  useEffect(() => {
    let active = true;
    api<any>(`/customers/${encodeURIComponent(customer.id)}/link-options`).then(result => {
      if (!active) return;
      setOptions(result);
      setForm(kind === 'time_report' ? { program_id: result.linked_programs?.[0]?.id || '', contract_id: result.linked_contracts?.[0]?.id || '', month: currentMonth, worker_name: state.me?.username || '' } : kind === 'program' ? { owner: state.me?.username || '' } : kind === 'entity' ? { country: customer.country || '' } : { currency: 'SEK', weekly_hours: 40, default_hourly_rate: 0 });
    }).catch(reason => { if (active) setError(errorText(reason)); });
    return () => { active = false; };
  }, [customer.id, kind]);

  const records = useMemo(() => {
    if (!options) return [];
    const key = kind === 'time_report' ? 'time_reports' : kind === 'entity' ? 'entities' : `${kind}s`;
    return options[key] || [];
  }, [options, kind]);
  const period = monthPeriod(form.month || currentMonth);
  const recordLabel = (row: any) => kind === 'time_report' ? `${row.id} · ${row.period || row.period_start} · ${row.owner}` : `${row.name}${row.code ? ` · ${row.code}` : ''}${row.supplier_contract_id ? ` · ${row.supplier_contract_id}` : ''}`;
  const valid = kind === 'time_report' ? Boolean(form.program_id && form.contract_id && (mode === 'link' ? selectedId : period.period_start)) : mode === 'link' ? Boolean(selectedId) : Boolean(String(form.name || '').trim());

  const submit = async () => {
    if (!valid || busy) return;
    setBusy(true);
    setError('');
    try {
      const payload = mode === 'link' ? { mode, kind, id: selectedId, ...(kind === 'time_report' ? { program_id: form.program_id, contract_id: form.contract_id } : {}) } : { mode, kind, ...form, ...(kind === 'time_report' ? period : {}) };
      await api(`/customers/${encodeURIComponent(customer.id)}/linked-work`, 'POST', payload);
      window.dispatchEvent(new CustomEvent('hub:linked-work-changed', { detail: { customerId: customer.id, kind } }));
      toast.push('success', `${labels.singular} ${mode === 'create' ? 'created and linked' : 'linked'}`);
      await onSaved();
      onClose();
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };

  const recordSelect = (label: string, value: string, onChange: (value: string) => void, rows: any[], placeholder?: string) => <FormField label={label}><select aria-label={label} value={value} onChange={event => onChange(event.target.value)} className={inputClass}><option value="">— choose {placeholder || labels.singular.toLowerCase()} —</option>{rows.map(row => <option key={row.id} value={row.id}>{kind === 'time_report' && (label.includes('program') || label.includes('contract')) ? row.name : recordLabel(row)}</option>)}</select></FormField>;

  return (
    <Modal wide title={`${labels.singular} · ${customer.name}`} subtitle="Create a record pre-filled for this customer or link an existing unlinked record." onClose={onClose} footer={<><button type="button" onClick={onClose} className="btn-glass px-3 py-1.5 text-xs font-semibold">Cancel</button><button type="button" disabled={!valid || busy || !options} onClick={() => void submit()} className="btn-glass-primary px-3 py-1.5 text-xs font-bold disabled:opacity-40">{busy ? 'Saving…' : mode === 'create' ? `Create & Link ${labels.singular}` : `Link ${labels.singular}`}</button></>}>
      <div className="mb-4 flex w-fit rounded-full border border-line bg-[var(--surface-soft)] p-1" aria-label={`${labels.plural} action mode`}>
        {(['create', 'link'] as const).map(value => <button type="button" key={value} aria-pressed={mode === value} onClick={() => { setMode(value); setError(''); setSelectedId(''); }} className={mode === value ? 'rounded-full bg-navy px-4 py-1.5 text-xs font-bold text-white' : 'rounded-full px-4 py-1.5 text-xs font-bold text-slate-500'}>{value === 'create' ? `+ New ${labels.singular}` : `Link Existing ${labels.singular}`}</button>)}
      </div>
      {error && <div className="mb-3"><ErrorState message={error} /></div>}
      {!options && !error ? <EmptyState>Loading linked-work choices…</EmptyState> : <>
        {mode === 'link' && <>{recordSelect(`Existing unlinked ${labels.singular} *`, selectedId, setSelectedId, records)}{records.length === 0 && <p className="mb-3 rounded-xl bg-amber-500/10 p-3 text-[11px] text-amber-800">No unlinked {labels.plural.toLowerCase()} are available. Create a new record instead.</p>}</>}
        {mode === 'create' && kind === 'contract' && <div className="grid gap-3 sm:grid-cols-2"><FormField label="Contract name *"><input aria-label="Contract name" value={form.name || ''} onChange={event => setForm({ ...form, name: event.target.value })} className={inputClass} /></FormField><FormField label="Supplier contract ID"><input aria-label="Supplier contract ID" value={form.supplier_contract_id || ''} onChange={event => setForm({ ...form, supplier_contract_id: event.target.value })} className={inputClass} /></FormField><FormField label="Currency"><input aria-label="Currency" value={form.currency || 'SEK'} onChange={event => setForm({ ...form, currency: event.target.value.toUpperCase() })} className={inputClass} /></FormField><FormField label="Hourly rate"><input aria-label="Hourly rate" type="number" min="0" step="any" value={form.default_hourly_rate ?? 0} onChange={event => setForm({ ...form, default_hourly_rate: event.target.value })} className={inputClass} /></FormField><FormField label="Working hours per week"><input aria-label="Working hours per week" type="number" min="0.01" step="any" value={form.weekly_hours ?? 40} onChange={event => setForm({ ...form, weekly_hours: event.target.value })} className={inputClass} /></FormField><FormField label="Start date"><input aria-label="Start date" type="date" value={form.start_date || ''} onChange={event => setForm({ ...form, start_date: event.target.value })} className={inputClass} /></FormField><FormField label="End date"><input aria-label="End date" type="date" value={form.end_date || ''} onChange={event => setForm({ ...form, end_date: event.target.value })} className={inputClass} /></FormField></div>}
        {mode === 'create' && kind === 'program' && <div className="grid gap-3 sm:grid-cols-2"><FormField label="Program name *"><input aria-label="Program name" value={form.name || ''} onChange={event => setForm({ ...form, name: event.target.value })} className={inputClass} /></FormField><FormField label="Code"><input aria-label="Program code" value={form.code || ''} onChange={event => setForm({ ...form, code: event.target.value })} className={inputClass} /></FormField><FormField label="Program owner"><UserSelect ariaLabel="Program owner" value={form.owner || ''} onChange={value => setForm({ ...form, owner: value })} /></FormField><div className="sm:col-span-2"><FormField label="Description"><textarea aria-label="Program description" rows={3} value={form.description || ''} onChange={event => setForm({ ...form, description: event.target.value })} className={inputCls} /></FormField></div></div>}
        {mode === 'create' && kind === 'entity' && <div className="grid gap-3 sm:grid-cols-2"><FormField label="Entity name *"><input aria-label="Entity name" value={form.name || ''} onChange={event => setForm({ ...form, name: event.target.value })} className={inputClass} /></FormField><FormField label="Code"><input aria-label="Entity code" value={form.code || ''} onChange={event => setForm({ ...form, code: event.target.value })} className={inputClass} /></FormField><FormField label="Country"><input aria-label="Entity country" value={form.country || ''} onChange={event => setForm({ ...form, country: event.target.value })} className={inputClass} /></FormField><FormField label="City"><input aria-label="Entity city" value={form.city || ''} onChange={event => setForm({ ...form, city: event.target.value })} className={inputClass} /></FormField></div>}
        {kind === 'time_report' && <div className="grid gap-3 sm:grid-cols-2">{recordSelect('Linked program *', form.program_id || '', value => setForm({ ...form, program_id: value }), options?.linked_programs || [], 'program')}{recordSelect('Linked contract *', form.contract_id || '', value => setForm({ ...form, contract_id: value }), options?.linked_contracts || [], 'contract')}{mode === 'create' && <><FormField label="Period month *"><input aria-label="Period month" type="month" value={form.month || currentMonth} onChange={event => setForm({ ...form, month: event.target.value })} className={inputClass} /></FormField><FormField label="Worker"><UserSelect ariaLabel="Time report worker" onlyTimeReporters value={form.worker_name || ''} onChange={value => setForm({ ...form, worker_name: value })} /></FormField></>}</div>}
        {kind === 'time_report' && ((options?.linked_programs || []).length === 0 || (options?.linked_contracts || []).length === 0) && <p className="mt-3 rounded-xl bg-blue-500/10 p-3 text-[11px] leading-5 text-blue-800">Create and link at least one Program and one Contract first. The new time report will use the matching monthly contract hours.</p>}
      </>}
    </Modal>
  );
}
