import { useMemo, useState } from 'react';
import { RotateCw } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { calculateContractBudget } from '../../lib/contractBudget';
import { ErrorState, inputCls } from '../ui';
import { FormField, Modal } from '../Dialog';
import CustomerSelect from '../CustomerSelect';
import UserSelect from '../UserSelect';

const buttonCls = 'rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40';
const secondaryCls = 'rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600';
const errorText = (reason: unknown) => reason instanceof ApiError ? String(reason.data?.error || reason.message) : String(reason);
const metric = (value: number) => Number(value.toFixed(2)).toLocaleString(undefined, { maximumFractionDigits: 2 });

function initialContract(contract: any) {
  const weeklyHours = Number(contract.weekly_hours ?? 40) || 40;
  const rate = Number(contract.default_hourly_rate || 0);
  const storedTotal = Number(contract.total_budget || 0);
  const derived = calculateContractBudget(contract.start_date || '', contract.end_date || '', rate, weeklyHours);
  const legacyCap = Boolean(contract.id && storedTotal && (!derived || Math.abs(storedTotal - derived.totalBudget) > 0.01));
  return {
    ...contract,
    customer_id: contract.customer_id || '',
    client_name: contract.client_name || '',
    weekly_hours: weeklyHours,
    default_hourly_rate: rate,
    total_budget: storedTotal,
    budget_manual_override: Boolean(Number(contract.budget_manual_override)) || legacyCap,
  };
}

function TextField({ label, value, onChange, type = 'text', required = false, min }: { label: string; value: string | number; onChange: (value: string) => void; type?: string; required?: boolean; min?: string }) {
  return <FormField label={label}><input aria-label={label} required={required} type={type} min={min} step={type === 'number' ? 'any' : undefined} value={value} onChange={event => onChange(event.target.value)} className={inputCls + ' py-1.5 text-xs'} /></FormField>;
}

export default function ContractSettings({ contract, onClose, onSaved }: { contract: any; onClose: () => void; onSaved: () => void }) {
  const [edit, setEdit] = useState<any>(() => initialContract(contract));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const derived = useMemo(() => calculateContractBudget(edit.start_date || '', edit.end_date || '', Number(edit.default_hourly_rate || 0), Number(edit.weekly_hours || 0)), [edit.start_date, edit.end_date, edit.default_hourly_rate, edit.weekly_hours]);
  const manual = Boolean(edit.budget_manual_override);
  const totalValue = manual ? (edit.total_budget ?? '') : (derived?.totalBudget ?? edit.total_budget ?? 0);
  const invalidPeriod = Boolean(edit.start_date && edit.end_date && !derived);
  const saveDisabled = busy || !edit.name?.trim() || (!edit.id && !edit.customer_id) || invalidPeriod || Number(edit.weekly_hours) <= 0 || Number(edit.default_hourly_rate) < 0 || Number(totalValue || 0) < 0;

  const update = (key: string, value: unknown) => setEdit((current: any) => ({ ...current, [key]: value }));
  const save = async () => {
    if (saveDisabled) return;
    setBusy(true);
    setError('');
    try {
      await api('/contracts', 'POST', {
        ...edit,
        default_hourly_rate: Number(edit.default_hourly_rate || 0),
        weekly_hours: Number(edit.weekly_hours),
        total_budget: Number(totalValue || 0),
        budget_manual_override: manual,
      });
      onSaved();
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={edit.id ? 'Edit contract' : 'New contract'} onClose={onClose} wide footer={<><button type="button" className={secondaryCls} onClick={onClose}>Cancel</button><button type="button" className={buttonCls} disabled={saveDisabled} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</button></>}>
      {error && <div className="mb-3"><ErrorState message={error} /></div>}
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Contract name *" required value={edit.name || ''} onChange={value => update('name', value)} />
        <TextField label="Supplier contract ID" value={edit.supplier_contract_id || ''} onChange={value => update('supplier_contract_id', value)} />
        <FormField label={edit.id ? 'Customer' : 'Customer *'}>
          <CustomerSelect value={edit.customer_id || ''} onChange={(customerId, customer) => setEdit((current: any) => ({ ...current, customer_id: customerId, client_name: customer?.name || '' }))} />
        </FormField>
        <TextField label="Supplier / entity" value={edit.supplier_entity || ''} onChange={value => update('supplier_entity', value)} />
        <TextField label="Start date" type="date" value={edit.start_date || ''} onChange={value => update('start_date', value)} />
        <TextField label="End date" type="date" value={edit.end_date || ''} onChange={value => update('end_date', value)} />
        <TextField label="Currency" value={edit.currency || 'SEK'} onChange={value => update('currency', value.toUpperCase())} />
        <TextField label="Billing email" type="email" value={edit.billing_email || ''} onChange={value => update('billing_email', value)} />
        <TextField label="Hourly rate *" required type="number" min="0" value={edit.default_hourly_rate ?? 0} onChange={value => update('default_hourly_rate', value)} />
        <TextField label="Default period hours" type="number" min="0" value={edit.default_period_hours ?? 0} onChange={value => update('default_period_hours', value)} />
        <TextField label="Overtime rate" type="number" min="0" value={edit.overtime_rate ?? 0} onChange={value => update('overtime_rate', value)} />
        <TextField label="Standby rate" type="number" min="0" value={edit.standby_rate ?? 0} onChange={value => update('standby_rate', value)} />
      </div>
      <section className="mt-3 rounded-2xl border border-line bg-white/50 p-3" aria-label="Contract budget calculation">
        <div className="mb-2 flex flex-wrap items-center gap-2"><h4 className="text-xs font-bold text-navy">Period budget</h4>{manual && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[9px] font-bold uppercase text-amber-800">Manual cap</span>}<span className="flex-1" />{manual && <button type="button" onClick={() => setEdit((current: any) => ({ ...current, budget_manual_override: false, total_budget: derived?.totalBudget ?? 0 }))} disabled={!derived} className="inline-flex items-center gap-1 rounded text-[10px] font-bold text-blue-600 hover:underline disabled:opacity-40"><RotateCw size={11} />Recalculate from period</button>}</div>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Working hours per week *" required type="number" min="0.01" value={edit.weekly_hours} onChange={value => update('weekly_hours', value)} />
          <FormField label="Total Budget">
            <div className="flex items-center gap-2"><input aria-label="Total Budget" type="number" min="0" step="any" value={totalValue} onChange={event => setEdit((current: any) => ({ ...current, total_budget: event.target.value, budget_manual_override: true }))} className={inputCls + ' py-1.5 text-xs'} /><span className="shrink-0 text-[11px] font-semibold text-slate-500">{edit.currency || 'SEK'}</span></div>
          </FormField>
        </div>
        {derived ? <p className="mt-1 text-[11px] font-semibold text-slate-600">Calculated: {metric(Number(edit.default_hourly_rate || 0))} × {metric(derived.workingHours)} hrs for {metric(derived.weeks)} weeks</p> : <p className="mt-1 text-[11px] text-slate-500">Enter valid start/end dates, hourly rate, and weekly hours to calculate.</p>}
        {derived && <p className="mt-0.5 text-[10px] text-slate-500">{derived.inclusiveDays} inclusive days · {metric(derived.workingHours)} working hours · Editing Total Budget enables a manual cap.</p>}
        {invalidPeriod && <p role="alert" className="mt-1 text-[11px] font-semibold text-rose-600">Enter a valid period with End date on or after Start date.</p>}
      </section>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <FormField label="Worker / User"><UserSelect value={edit.worker_name || ''} onChange={value => update('worker_name', value)} /></FormField>
        <FormField label="Client contact"><UserSelect value={edit.client_contact_name || ''} onChange={value => update('client_contact_name', value)} /></FormField>
        <FormField label="Supplier contact"><UserSelect value={edit.supplier_contact_name || ''} onChange={value => update('supplier_contact_name', value)} /></FormField>
        <FormField label="Time reporter"><UserSelect onlyTimeReporters value={edit.time_reporter_name || ''} onChange={value => update('time_reporter_name', value)} /></FormField>
      </div>
      <FormField label="Self-billing notice"><textarea rows={3} value={edit.notice_text || ''} onChange={event => update('notice_text', event.target.value)} className={inputCls + ' mt-1'} /></FormField>
    </Modal>
  );
}
