import { useEffect, useMemo, useState } from 'react';
import { RotateCw } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { calculateContractBudget, type Holiday } from '../../lib/contractBudget';
import { ErrorState, inputCls } from '../ui';
import { FormField, Modal } from '../Dialog';
import CustomerSelect from '../CustomerSelect';
import UserSelect from '../UserSelect';

const buttonCls = 'rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40';
const secondaryCls = 'rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600';
const errorText = (reason: unknown) => reason instanceof ApiError ? String(reason.data?.error || reason.message) : String(reason);
const metric = (value: number) => Number(value.toFixed(2)).toLocaleString(undefined, { maximumFractionDigits: 2 });

function storedOverrides(value: unknown): Record<string, number> {
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value || '{}') : value;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).map(([month, raw]) => {
      const candidate = raw && typeof raw === 'object' ? (raw as any).hours ?? (raw as any).override_hours : raw;
      return [month, Number(candidate)];
    }).filter(([, hours]) => Number.isFinite(hours) && Number(hours) >= 0)) as Record<string, number>;
  } catch {
    return {};
  }
}

function initialContract(contract: any) {
  const weeklyHours = Number(contract.weekly_hours ?? 40) || 40;
  const rate = Number(contract.default_hourly_rate || 0);
  return {
    ...contract,
    customer_id: contract.customer_id || '',
    client_name: contract.client_name || '',
    contract_country: contract.contract_country || '',
    monthly_hours_json: storedOverrides(contract.monthly_hours_json),
    weekly_hours: weeklyHours,
    default_hourly_rate: rate,
    total_budget: Number(contract.total_budget || 0),
    budget_manual_override: Boolean(Number(contract.budget_manual_override)),
  };
}

function TextField({ label, value, onChange, type = 'text', required = false, min }: { label: string; value: string | number; onChange: (value: string) => void; type?: string; required?: boolean; min?: string }) {
  return <FormField label={label}><input aria-label={label} required={required} type={type} min={min} step={type === 'number' ? 'any' : undefined} value={value} onChange={event => onChange(event.target.value)} className={inputCls + ' py-1.5 text-xs'} /></FormField>;
}

export default function ContractSettings({ contract, onClose, onSaved }: { contract: any; onClose: () => void; onSaved: () => void }) {
  const [edit, setEdit] = useState<any>(() => initialContract(contract));
  const [calendars, setCalendars] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    api<any>('/holiday-calendars').then(result => setCalendars(result.items || [])).catch(reason => setError(errorText(reason)));
  }, []);
  const holidays: Holiday[] = useMemo(() => calendars.find(calendar => String(calendar.country_code).toUpperCase() === String(edit.contract_country || '').toUpperCase())?.holidays || [], [calendars, edit.contract_country]);
  const monthlyValid = Object.entries(edit.monthly_hours_json || {}).every(([month, value]) => /^\d{4}-\d{2}$/.test(month) && Number.isFinite(Number(value)) && Number(value) >= 0);
  const safeOverrides = Object.fromEntries(Object.entries(edit.monthly_hours_json || {}).filter(([month, value]) => /^\d{4}-\d{2}$/.test(month) && Number.isFinite(Number(value)) && Number(value) >= 0)) as Record<string, number>;
  const derived = useMemo(() => calculateContractBudget(edit.start_date || '', edit.end_date || '', Number(edit.default_hourly_rate || 0), Number(edit.weekly_hours || 0), edit.contract_country || '', holidays, safeOverrides), [edit.start_date, edit.end_date, edit.default_hourly_rate, edit.weekly_hours, edit.contract_country, holidays, edit.monthly_hours_json]);
  const manual = Boolean(edit.budget_manual_override);
  const totalValue = manual ? (edit.total_budget ?? '') : (derived?.totalBudget ?? edit.total_budget ?? 0);
  const invalidPeriod = Boolean(edit.start_date && edit.end_date && !derived);
  const saveDisabled = busy || !edit.name?.trim() || (!edit.id && !edit.customer_id) || invalidPeriod || !monthlyValid || Number(edit.weekly_hours) <= 0 || Number(edit.default_hourly_rate) < 0 || Number(totalValue || 0) < 0;

  const update = (key: string, value: unknown) => setEdit((current: any) => ({ ...current, [key]: value }));
  const updateOverride = (month: string, value: string) => setEdit((current: any) => {
    const overrides = { ...(current.monthly_hours_json || {}) };
    if (value.trim() === '') delete overrides[month];
    else overrides[month] = Number(value);
    return { ...current, monthly_hours_json: overrides };
  });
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
        contract_country: edit.contract_country || '',
        monthly_hours_json: JSON.stringify(edit.monthly_hours_json || {}),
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
          <CustomerSelect value={edit.customer_id || ''} onChange={(customerId, customer) => {
            const country = String(customer?.country_code || '').toUpperCase() || (String(customer?.country || '').toLowerCase() === 'sweden' ? 'SE' : '');
            setEdit((current: any) => ({ ...current, customer_id: customerId, client_name: customer?.name || '', contract_country: country || current.contract_country }));
          }} />
        </FormField>
        <TextField label="Supplier / entity" value={edit.supplier_entity || ''} onChange={value => update('supplier_entity', value)} />
        <TextField label="Start date" type="date" value={edit.start_date || ''} onChange={value => update('start_date', value)} />
        <TextField label="End date" type="date" value={edit.end_date || ''} onChange={value => update('end_date', value)} />
        <TextField label="Currency" value={edit.currency || 'SEK'} onChange={value => update('currency', value.toUpperCase())} />
        <TextField label="Billing email" type="email" value={edit.billing_email || ''} onChange={value => update('billing_email', value)} />
        <TextField label="Hourly rate *" required type="number" min="0" value={edit.default_hourly_rate ?? 0} onChange={value => update('default_hourly_rate', value)} />
        <TextField label="Default period hours (fallback)" type="number" min="0" value={edit.default_period_hours ?? 0} onChange={value => update('default_period_hours', value)} />
        <TextField label="Overtime rate" type="number" min="0" value={edit.overtime_rate ?? 0} onChange={value => update('overtime_rate', value)} />
        <TextField label="Standby rate" type="number" min="0" value={edit.standby_rate ?? 0} onChange={value => update('standby_rate', value)} />
      </div>
      <section className="mt-3 rounded-2xl border border-line bg-white/50 p-3" aria-label="Contract budget calculation">
        <div className="mb-2 flex flex-wrap items-center gap-2"><h4 className="text-xs font-bold text-navy">Period budget</h4>{manual && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[9px] font-bold uppercase text-amber-800">Manual cap</span>}<span className="flex-1" />{manual && <button type="button" onClick={() => setEdit((current: any) => ({ ...current, budget_manual_override: false, total_budget: derived?.totalBudget ?? 0 }))} disabled={!derived} className="inline-flex items-center gap-1 rounded text-[10px] font-bold text-blue-600 hover:underline disabled:opacity-40"><RotateCw size={11} />Recalculate from period</button>}</div>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Working hours per week *" required type="number" min="0.01" value={edit.weekly_hours} onChange={value => update('weekly_hours', value)} />
          <FormField label="Location / Holiday Calendar"><select aria-label="Location / Holiday Calendar" value={edit.contract_country || ''} onChange={event => update('contract_country', event.target.value)} className={inputCls + ' py-1.5 text-xs'}><option value="">Weekdays only — no holiday calendar</option>{calendars.map(calendar => <option key={calendar.id} value={calendar.country_code}>{calendar.country_code} · {calendar.name}</option>)}{edit.contract_country && !calendars.some(calendar => calendar.country_code === edit.contract_country) && <option value={edit.contract_country}>{edit.contract_country} · Saved calendar</option>}</select></FormField>
          <FormField label="Total Budget"><div className="flex items-center gap-2"><input aria-label="Total Budget" type="number" min="0" step="any" value={totalValue} onChange={event => setEdit((current: any) => ({ ...current, total_budget: event.target.value, budget_manual_override: true }))} className={inputCls + ' py-1.5 text-xs'} /><span className="shrink-0 text-[11px] font-semibold text-slate-500">{edit.currency || 'SEK'}</span></div></FormField>
        </div>
        {derived ? <>
          <p className="mt-2 text-[11px] font-semibold text-slate-600">Calculated: {metric(Number(edit.default_hourly_rate || 0))} × {metric(derived.workingHours)} exact hours across {derived.months.length} month{derived.months.length === 1 ? '' : 's'}</p>
          <p className="mt-0.5 text-[10px] text-slate-500">{derived.inclusiveDays} inclusive calendar days · Monday–Friday less active {edit.contract_country || 'local'} holidays · Final budget rounded only once</p>
          <div className="mt-3 max-w-full overflow-x-auto rounded-xl border border-line">
            <table className="w-full min-w-[590px] text-[11px]"><thead><tr className="border-b border-line bg-slate-500/5 text-left text-[9px] uppercase tracking-wide text-slate-500"><th className="px-2 py-2">Month</th><th className="px-2 py-2">Workdays</th><th className="px-2 py-2">Holidays</th><th className="px-2 py-2 text-right">Default Hrs</th><th className="px-2 py-2 text-right">Override Hrs</th></tr></thead><tbody>{derived.months.map(month => <tr key={month.month} className="border-b border-line last:border-0"><td className="px-2 py-1.5 font-bold text-navy">{month.month}<div className="text-[9px] font-normal text-slate-400">{month.periodStart} → {month.periodEnd}</div></td><td className="px-2 py-1.5 tabular" title={`${month.weekdays} weekdays minus ${month.holidayDays} holiday days`}>{metric(month.workdays)}</td><td className="max-w-40 px-2 py-1.5" title={month.holidays.map(holiday => `${holiday.holiday_date} ${holiday.name}`).join('\n')}>{month.holidayCount ? `${month.holidayCount} · −${metric(month.holidayDays)}d` : '—'}</td><td className="px-2 py-1.5 text-right tabular">{metric(month.defaultHours)}</td><td className="px-2 py-1.5 text-right"><input aria-label={`Override hours for ${month.month}`} type="number" min="0" step="any" placeholder={metric(month.defaultHours)} value={edit.monthly_hours_json?.[month.month] ?? ''} onChange={event => updateOverride(month.month, event.target.value)} className={inputCls + ' ml-auto w-24 px-2 py-1 text-right text-[11px]'} /></td></tr>)}</tbody><tfoot><tr className="bg-slate-500/5 font-bold text-navy"><td className="px-2 py-2" colSpan={3}>Exact total</td><td className="px-2 py-2 text-right tabular" colSpan={2}>{metric(derived.workingHours)} hrs · {metric(derived.totalBudget)} {edit.currency || 'SEK'}</td></tr></tfoot></table>
          </div>
          <p className="mt-1 text-[10px] leading-4 text-slate-500">Leave Override Hrs blank to use the calendar default. New Time Reporting Periods use the matching month automatically; the legacy default is only a fallback.</p>
        </> : <p className="mt-1 text-[11px] text-slate-500">Enter valid start/end dates, hourly rate, and weekly hours to calculate.</p>}
        {!monthlyValid && <p role="alert" className="mt-1 text-[11px] font-semibold text-rose-600">Monthly overrides must be finite, non-negative numbers keyed by YYYY-MM.</p>}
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
