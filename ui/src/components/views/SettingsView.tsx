import { useCallback, useEffect, useState } from 'react';
import { Building2, Factory, Map, Layers, FileText, Link2, Users, SlidersHorizontal, Palette, Coins, Mail, ArrowUp, ArrowDown, Pencil, Archive, RotateCcw, Trash2, FolderInput, RefreshCw, Sparkles, UserPlus } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { useHub } from '../../store/HubContext';
import { applyPreferences, type Preferences } from '../../lib/preferences';
import { cn, formatStatus } from '../../utils';
import { Card, EmptyState, ErrorState, LoadingState, inputCls } from '../ui';
import { ConfirmDialog, FormField, Modal, useToast } from '../Dialog';
import RowActionMenu from '../RowActionMenu';
import UserSelect from '../UserSelect';
import EmployerSelect from '../EmployerSelect';
import IndustrySelect, { type IndustryItem } from '../IndustrySelect';
import CustomerSelect from '../CustomerSelect';
import CustomerCardView from './CustomerCardView';
import MailSettings from './MailSettings';
import MistralSettings from './MistralSettings';
import ContractSettings from './ContractSettings';
import { publishBreadcrumb } from '../BreadcrumbBar';

const errorText = (reason: unknown) => reason instanceof ApiError ? String(reason.data?.error || reason.message) : String(reason);
const buttonCls = 'rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40';
const secondaryCls = 'rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600';
const CUSTOMER_MANAGEMENT_MESSAGE = "Customer management is not enabled for your user type. Ask an Admin to enable 'Manage Customers' in Settings → Users.";
const CUSTOMER_READ_ONLY_MESSAGE = `Read-only access — ${CUSTOMER_MANAGEMENT_MESSAGE}`;

function TextField({ label, value, onChange, type = 'text', required = false }: { label: string; value: string; onChange: (value: string) => void; type?: string; required?: boolean }) {
  return <FormField label={label}><input aria-label={label} required={required} type={type} step={type === 'number' ? 'any' : undefined} value={value} onChange={event => onChange(event.target.value)} className={inputCls + ' py-1.5 text-xs'} /></FormField>;
}

function CustomerListLogo({ customer }: { customer: any }) {
  const src = customer.logo_data || customer.logo_url || '';
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  return <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-line bg-white/80 p-1 text-slate-500">{src && !failed ? <img src={src} alt="" className="h-full w-full object-contain" onError={() => setFailed(true)} /> : <Building2 size={17} aria-hidden="true" />}</span>;
}

function CustomersTab({ onOpenCustomer }: { onOpenCustomer: (id: string, addPerson?: boolean) => void }) {
  const toast = useToast();
  const { state } = useHub();
  const me = state.me;
  const canManageCustomers = Boolean(me?.role === 'admin' || me?.user_type === 'admin' || me?.permissions?.can_manage_customers);
  const [rows, setRows] = useState<any[] | null>(null);
  const [error, setError] = useState('');
  const [edit, setEdit] = useState<any | null>(null);
  const [remove, setRemove] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [newCustomer, setNewCustomer] = useState({ name: '', country: '' });
  const [createError, setCreateError] = useState('');
  const load = useCallback(() => api<any[]>('/customers').then(setRows).catch(reason => setError(errorText(reason))), []);
  useEffect(() => { load(); }, [load]);

  const openNew = () => {
    if (!canManageCustomers) {
      setCreateError(CUSTOMER_MANAGEMENT_MESSAGE);
      return;
    }
    setCreateError('');
    setShowNew(true);
  };

  const create = async (autoEnrich: boolean) => {
    if (!canManageCustomers) {
      setShowNew(false);
      setCreateError(CUSTOMER_MANAGEMENT_MESSAGE);
      return;
    }
    if (!newCustomer.name.trim() || !newCustomer.country.trim()) return;
    setBusy(true);
    setCreateError('');
    try {
      const result = await api<any>('/customers', 'POST', { ...newCustomer, auto_enrich: autoEnrich });
      setShowNew(false);
      setNewCustomer({ name: '', country: '' });
      toast.push('success', 'Customer created — opening Customer Card');
      await load();
      onOpenCustomer(result.id);
    } catch (reason) { setCreateError(errorText(reason)); } finally { setBusy(false); }
  };

  const save = async () => {
    if (!canManageCustomers) {
      setEdit(null);
      setError(CUSTOMER_MANAGEMENT_MESSAGE);
      return;
    }
    if (!edit?.name?.trim()) return;
    setBusy(true);
    setError('');
    try {
      await api('/customers', 'POST', edit);
      setEdit(null);
      toast.push('success', 'Customer saved');
      load();
    } catch (reason) { setError(errorText(reason)); } finally { setBusy(false); }
  };

  const enrich = async (customer: any) => {
    if (!canManageCustomers) {
      toast.push('error', CUSTOMER_MANAGEMENT_MESSAGE);
      return;
    }
    setBusy(true);
    try {
      const result = await api<any>(`/customers/${customer.id}/refresh`, 'POST', {});
      toast.push('success', result.found ? 'Logo and company info refreshed' : 'No newer public record found; saved data is unchanged');
      load();
    } catch (reason) { toast.push('error', errorText(reason)); } finally { setBusy(false); }
  };

  const actions = (row: any) => [
    { label: 'Open Customer Card', icon: Building2, onClick: () => onOpenCustomer(row.id) },
    ...(canManageCustomers ? [
      { label: 'Add Person', icon: UserPlus, onClick: () => onOpenCustomer(row.id, true) },
      { label: 'Edit', icon: Pencil, onClick: () => setEdit({ ...row }) },
      { label: 'Refresh Logo & Info', icon: RefreshCw, onClick: () => enrich(row) },
      { label: row.status === 'active' ? 'Archive' : 'Restore', icon: Archive, onClick: () => api(`/customers/${row.id}/status`, 'POST', { status: row.status === 'active' ? 'archived' : 'active' }).then(load).catch(reason => toast.push('error', errorText(reason))) },
      { label: 'Delete', icon: Trash2, destructive: true, divider: true, onClick: () => setRemove(row) },
    ] : []),
  ];

  return (
    <Card className="p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2"><div><h3 className="text-sm font-bold text-navy">Customers</h3><p className="text-[11px] text-slate-500">Two-field quick create, offline-safe logos, and external people</p></div><span className="flex-1" />{canManageCustomers && <button type="button" className={buttonCls} onClick={openNew}>+ Add New Customer</button>}</div>
      {me && !canManageCustomers && <div className="glass-panel mb-3 rounded-xl px-3 py-2 text-[11px] leading-5 text-slate-600">{CUSTOMER_READ_ONLY_MESSAGE}</div>}
      {error && <div className="mb-3"><ErrorState message={error} /></div>}
      {!rows ? <LoadingState /> : rows.length === 0 ? <EmptyState>No customers yet.</EmptyState> : <>
        <div className="hidden overflow-x-auto sm:block"><table className="w-full min-w-[640px] text-xs"><thead><tr className="border-b text-left text-[10px] uppercase text-slate-400"><th className="px-2 py-2">Customer</th><th>People</th><th>Links</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead><tbody>{rows.map(row => <tr key={row.id} className="border-b border-slate-100"><td className="px-2 py-2"><div className="flex items-center gap-2"><CustomerListLogo customer={row} /><div className="min-w-0"><button type="button" onClick={() => onOpenCustomer(row.id)} className="text-left font-bold text-navy hover:underline">{row.name}</button><div className="text-[10px] font-normal text-slate-400">{row.industry || row.country || 'Customer'}</div></div></div></td><td>{row.contact_count || 0}<div className="text-[10px] text-slate-400">{row.primary_contact_name || ''}</div></td><td>{row.contract_count} contracts · {row.program_count} programs</td><td><span className="rounded-full bg-slate-500/10 px-2 py-0.5 text-[10px] font-bold">{formatStatus(row.status)}</span></td><td className="text-right"><RowActionMenu label={`Actions for ${row.name}`} actions={actions(row)} /></td></tr>)}</tbody></table></div>
        <div className="space-y-2 sm:hidden">{rows.map(row => <article key={row.id} className="min-w-0 rounded-xl border border-slate-200 p-3"><div className="flex items-start gap-2"><CustomerListLogo customer={row} /><button type="button" onClick={() => onOpenCustomer(row.id)} className="min-w-0 flex-1 break-words text-left text-sm font-bold text-navy">{row.name}<span className="mt-1 block text-[10px] font-normal text-slate-400">{row.industry || row.country || 'Customer'}</span></button><RowActionMenu label={`Actions for ${row.name}`} actions={actions(row)} /></div><div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500"><span>{row.contact_count || 0} people</span><span>{row.contract_count} contracts</span><span>{row.program_count} programs</span><span className="rounded-full bg-slate-500/10 px-2 py-0.5 text-[10px] font-bold">{formatStatus(row.status)}</span></div></article>)}</div>
      </>}
      {showNew && canManageCustomers && <Modal title="+ Add New Customer" subtitle="Step 1 of 2 · Enrichment opens the full Customer Card next." onClose={() => setShowNew(false)} footer={<><button type="button" disabled={busy || !newCustomer.name.trim() || !newCustomer.country.trim()} onClick={() => create(false)} className="text-xs font-semibold text-slate-500 underline disabled:opacity-40">Skip enrichment & create</button><span className="flex-1" /><button type="button" onClick={() => create(true)} disabled={busy || !newCustomer.name.trim() || !newCustomer.country.trim()} className={buttonCls}>{busy ? 'Creating…' : 'Enrich & Next →'}</button></>}>
        {createError && <div className="mb-3"><ErrorState message={createError} /></div>}
        <FormField label="Customer Name *"><input autoFocus required value={newCustomer.name} onChange={event => setNewCustomer({ ...newCustomer, name: event.target.value })} className={inputCls + ' py-1.5 text-xs'} /></FormField>
        <FormField label="Country *"><input required value={newCustomer.country} onChange={event => setNewCustomer({ ...newCustomer, country: event.target.value })} className={inputCls + ' py-1.5 text-xs'} /></FormField>
      </Modal>}
      {edit && canManageCustomers && <Modal title="Edit Company Profile" onClose={() => setEdit(null)} wide footer={<><button type="button" className={secondaryCls} onClick={() => setEdit(null)}>Cancel</button><button type="button" className={secondaryCls} disabled={busy} onClick={() => enrich(edit)}>Refresh Logo & Info</button><button type="button" className={buttonCls} disabled={busy || !edit.name?.trim()} onClick={save}>{busy ? 'Saving…' : 'Save'}</button></>}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><TextField label="Customer Name *" required value={edit.name || ''} onChange={value => setEdit({ ...edit, name: value })} /><TextField label="Legal name" value={edit.legal_name || ''} onChange={value => setEdit({ ...edit, legal_name: value })} /><TextField label="Code" value={edit.code || ''} onChange={value => setEdit({ ...edit, code: value })} /><TextField label="Country" value={edit.country || ''} onChange={value => setEdit({ ...edit, country: value })} /><TextField label="Country code" value={edit.country_code || ''} onChange={value => setEdit({ ...edit, country_code: value })} /><TextField label="City" value={edit.city || ''} onChange={value => setEdit({ ...edit, city: value })} /><TextField label="Website" type="url" value={edit.website || ''} onChange={value => setEdit({ ...edit, website: value })} /><FormField label="Industry"><IndustrySelect value={edit.industry || ''} onChange={value => setEdit({ ...edit, industry: value })} /></FormField></div>
        <FormField label="Summary"><textarea rows={3} value={edit.summary || ''} onChange={event => setEdit({ ...edit, summary: event.target.value })} className={inputCls + ' mt-3'} /></FormField>
        <FormField label="Notes"><textarea rows={3} value={edit.notes || ''} onChange={event => setEdit({ ...edit, notes: event.target.value })} className={inputCls} /></FormField>
      </Modal>}
      {remove && canManageCustomers && <ConfirmDialog title="Delete customer?" destructive confirmLabel="Delete" message={`Delete ${remove.name}? Linked customers cannot be deleted.`} onCancel={() => setRemove(null)} onConfirm={async () => { try { await api('/customers/delete', 'POST', { id: remove.id }); setRemove(null); load(); } catch (reason) { setError(errorText(reason)); setRemove(null); } }} />}
    </Card>
  );
}

type IndustryForm = { id: string; name: string; sort_order: string; active: boolean; sync_customers: boolean };

function IndustriesTab() {
  const toast = useToast();
  const { state } = useHub();
  const isAdmin = state.me?.role === 'admin';
  const [rows, setRows] = useState<IndustryItem[] | null>(null);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'active' | 'archived' | 'all'>('active');
  const [edit, setEdit] = useState<IndustryForm | null>(null);
  const [remove, setRemove] = useState<IndustryItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [editError, setEditError] = useState('');

  const load = useCallback(async () => {
    try {
      const result = await api<{ items: IndustryItem[] }>('/industries?include_inactive=1');
      setRows(result.items);
      setError('');
    } catch (reason) {
      setError(errorText(reason));
    }
  }, []);

  useEffect(() => {
    void load();
    const refresh = () => { void load(); };
    window.addEventListener('hub:industries-changed', refresh);
    return () => window.removeEventListener('hub:industries-changed', refresh);
  }, [load]);

  const changed = () => window.dispatchEvent(new Event('hub:industries-changed'));
  const openCreate = () => {
    setEditError('');
    setEdit({ id: '', name: '', sort_order: String(rows?.length || 0), active: true, sync_customers: true });
  };
  const openEdit = (row: IndustryItem) => {
    setEditError('');
    setEdit({ id: row.id, name: row.name, sort_order: String(row.sort_order), active: Boolean(row.active), sync_customers: true });
  };
  const save = async () => {
    if (!edit) return;
    const sortOrder = Number(edit.sort_order);
    if (!edit.name.trim() || !Number.isInteger(sortOrder)) {
      setEditError('Enter a name and a whole-number sort order.');
      return;
    }
    setBusy(true);
    setEditError('');
    try {
      await api('/industries', 'POST', { id: edit.id || undefined, name: edit.name.trim(), sort_order: sortOrder, active: edit.active ? 1 : 0, sync_customers: edit.sync_customers });
      changed();
      setEdit(null);
      toast.push('success', edit.id ? 'Industry saved' : 'Industry added');
    } catch (reason) {
      setEditError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };
  const setStatus = async (row: IndustryItem) => {
    setBusy(true);
    setError('');
    try {
      await api(`/industries/${encodeURIComponent(row.id)}/status`, 'POST', { active: row.active ? 0 : 1 });
      changed();
      toast.push('success', row.active ? 'Industry archived; customer values preserved' : 'Industry restored');
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };
  const move = async (row: IndustryItem, offset: number) => {
    if (!rows) return;
    const from = rows.findIndex(item => item.id === row.id);
    const to = from + offset;
    if (from < 0 || to < 0 || to >= rows.length) return;
    const reordered = [...rows];
    [reordered[from], reordered[to]] = [reordered[to], reordered[from]];
    setBusy(true);
    setError('');
    try {
      const updates = reordered.map((item, index) => ({ item, index })).filter(({ item, index }) => item.sort_order !== index);
      for (const { item, index } of updates) await api('/industries', 'POST', { id: item.id, name: item.name, sort_order: index, active: item.active });
      changed();
      toast.push('success', 'Industry order updated');
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };
  const removeIndustry = async () => {
    if (!remove) return;
    setBusy(true);
    setError('');
    try {
      await api('/industries/delete', 'POST', { id: remove.id });
      changed();
      setRemove(null);
      toast.push('success', 'Industry deleted');
    } catch (reason) {
      setError(errorText(reason));
      setRemove(null);
    } finally {
      setBusy(false);
    }
  };

  const visibleRows = (rows || []).filter(row => {
    const matchesStatus = statusFilter === 'all' || (statusFilter === 'active' ? Boolean(row.active) : !row.active);
    return matchesStatus && (!query.trim() || row.name.toLowerCase().includes(query.trim().toLowerCase()));
  });
  const statusPill = (row: IndustryItem) => <span className={cn('inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold', row.active ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-600')}>{row.active ? 'Active' : 'Archived'}</span>;
  const reorderButtons = (row: IndustryItem) => {
    const index = (rows || []).findIndex(item => item.id === row.id);
    return <div className="flex shrink-0 items-center gap-1"><button type="button" aria-label={`Move ${row.name} up`} title="Move up" disabled={!isAdmin || busy || index <= 0} onClick={() => void move(row, -1)} className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-blue-500/10 disabled:opacity-30"><ArrowUp size={13} /></button><button type="button" aria-label={`Move ${row.name} down`} title="Move down" disabled={!isAdmin || busy || index < 0 || index >= (rows?.length || 0) - 1} onClick={() => void move(row, 1)} className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-blue-500/10 disabled:opacity-30"><ArrowDown size={13} /></button></div>;
  };
  const actions = (row: IndustryItem) => [
    { label: 'Edit', icon: Pencil, onClick: () => openEdit(row) },
    { label: row.active ? 'Archive' : 'Restore', icon: row.active ? Archive : RotateCcw, onClick: () => { void setStatus(row); } },
    ...(row.usage_count === 0 ? [{ label: 'Delete', icon: Trash2, destructive: true, divider: true, onClick: () => setRemove(row) }] : []),
  ];

  return (
    <Card className="p-4">
      <div className="mb-4 flex flex-col gap-2 lg:flex-row lg:flex-wrap lg:items-center">
        <input aria-label="Search industries" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search industries…" className={inputCls + ' input-glass w-full rounded-xl py-1.5 text-xs lg:max-w-xs'} />
        <div className="flex flex-wrap gap-1" aria-label="Industry status filter">{(['active', 'archived', 'all'] as const).map(filter => <button type="button" key={filter} aria-pressed={statusFilter === filter} onClick={() => setStatusFilter(filter)} className={cn('rounded-full border px-3 py-1.5 text-[11px] font-bold capitalize', statusFilter === filter ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-200 bg-[var(--surface-soft)] text-slate-600')}>{filter}</button>)}</div>
        <span className="flex-1" />{isAdmin && <button type="button" disabled={busy} onClick={openCreate} className={buttonCls + ' w-full sm:w-auto'}>+ Add Industry</button>}
      </div>
      {error && <div className="mb-3"><ErrorState message={error} /></div>}
      {!rows ? <LoadingState label="Loading industries…" /> : visibleRows.length === 0 ? <EmptyState>No industries match this view.</EmptyState> : <>
        <div className="hidden overflow-x-auto sm:block"><table className="w-full min-w-[680px] text-xs"><thead><tr className="border-b text-left text-[10px] uppercase text-slate-400"><th className="px-2 py-2">Name</th><th>Linked Customers</th><th>Status</th><th>Order</th><th><span className="sr-only">Actions</span></th></tr></thead><tbody>{visibleRows.map(row => <tr key={row.id} className="border-b border-slate-100"><td className="max-w-0 px-2 py-2"><div className="break-words font-bold text-navy">{row.name}</div><div className="text-[10px] font-normal text-slate-400">{row.id}</div></td><td>{row.usage_count}</td><td>{statusPill(row)}</td><td>{reorderButtons(row)}</td><td className="text-right">{isAdmin && <RowActionMenu label={`Actions for industry ${row.name}`} actions={actions(row)} />}</td></tr>)}</tbody></table></div>
        <div className="space-y-2 sm:hidden">{visibleRows.map(row => <article key={row.id} className="min-w-0 rounded-xl border border-slate-200 bg-[var(--surface-soft)] p-3"><div className="flex items-start gap-2"><div className="min-w-0 flex-1"><h4 className="break-words text-sm font-bold text-navy">{row.name}</h4><div className="mt-0.5 break-all text-[10px] text-slate-400">{row.id}</div></div>{isAdmin && <RowActionMenu label={`Actions for industry ${row.name}`} actions={actions(row)} />}</div><div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-slate-500"><span>Linked Customers: <strong className="text-navy">{row.usage_count}</strong></span>{statusPill(row)}</div><div className="mt-3 flex items-center justify-between gap-2"><span className="text-[10px] font-bold uppercase text-slate-400">Order</span>{reorderButtons(row)}</div></article>)}</div>
      </>}
      {edit && isAdmin && <Modal title={edit.id ? 'Edit Industry' : 'Add Industry'} onClose={() => setEdit(null)} footer={<><button type="button" className={secondaryCls} onClick={() => setEdit(null)}>Cancel</button><button type="button" className={buttonCls} disabled={busy || !edit.name.trim()} onClick={() => void save()}>{busy ? 'Saving…' : 'Save Industry'}</button></>}>
        {editError && <div className="mb-3"><ErrorState message={editError} /></div>}
        <FormField label="Name *"><input autoFocus required aria-label="Industry name" value={edit.name} onChange={event => setEdit({ ...edit, name: event.target.value })} className={inputCls + ' input-glass rounded-xl py-1.5 text-xs'} /></FormField>
        <FormField label="Sort order"><input aria-label="Industry sort order" type="number" step={1} value={edit.sort_order} onChange={event => setEdit({ ...edit, sort_order: event.target.value })} className={inputCls + ' input-glass rounded-xl py-1.5 text-xs'} /></FormField>
        <label className="mb-3 flex items-center gap-2 text-xs font-semibold text-slate-600"><input type="checkbox" checked={edit.active} onChange={event => setEdit({ ...edit, active: event.target.checked })} />Active</label>
        {edit.id && <label className="flex items-start gap-2 text-xs font-semibold text-slate-600"><input type="checkbox" className="mt-0.5" checked={edit.sync_customers} onChange={event => setEdit({ ...edit, sync_customers: event.target.checked })} /><span>Update matching customers when renaming<span className="mt-1 block text-[11px] font-normal text-slate-500">Existing customer values are otherwise preserved.</span></span></label>}
      </Modal>}
      {remove && isAdmin && <ConfirmDialog title="Delete industry?" destructive confirmLabel="Delete" message={`Delete ${remove.name}? This is only allowed while no customers reference it.`} onCancel={() => setRemove(null)} onConfirm={() => void removeIndustry()} />}
    </Card>
  );
}

function EntitiesTab() {
  const toast = useToast();
  const [rows, setRows] = useState<any[] | null>(null);
  const [projects, setProjects] = useState<any[]>([]);
  const [edit, setEdit] = useState<any | null>(null);
  const [move, setMove] = useState<any | null>(null);
  const [projectMove, setProjectMove] = useState({ project_id: '', entity_id: '' });
  const [confirmMove, setConfirmMove] = useState<any | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    api<any[]>('/entities').then(setRows).catch(reason => setError(errorText(reason)));
    api<any>('/program').then(data => setProjects(data.projects || [])).catch(reason => setError(errorText(reason)));
  }, []);
  useEffect(() => { load(); }, [load]);
  const save = async () => {
    try {
      await api('/entities', 'POST', edit);
      setEdit(null);
      toast.push('success', 'Entity saved');
      load();
    } catch (reason) { setError(errorText(reason)); }
  };
  const moveEntity = async (confirmation = false) => {
    try {
      await api('/entities/move', 'POST', { id: move.id, parent_id: move.parent_id || null, confirm_move: confirmation });
      setMove(null);
      setConfirmMove(null);
      load();
    } catch (reason) {
      if (reason instanceof ApiError && reason.data?.conflict) setConfirmMove({ ...reason.data, parent_id: move.parent_id });
      else setError(errorText(reason));
    }
  };
  const moveProject = async (confirmation = false) => {
    try {
      await api('/entities/project-move', 'POST', { ...projectMove, entity_id: projectMove.entity_id || null, confirm_move: confirmation });
      setConfirmMove(null);
      setProjectMove({ project_id: '', entity_id: '' });
      toast.push('success', 'Project entity updated');
      load();
    } catch (reason) {
      if (reason instanceof ApiError && reason.data?.conflict) setConfirmMove({ ...reason.data, projectMove: true });
      else setError(errorText(reason));
    }
  };
  return (
    <Card className="p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2"><h3 className="text-sm font-bold text-navy">Entities</h3><span className="flex-1" /><button type="button" className={buttonCls} onClick={() => setEdit({ name: '', code: '', parent_id: '', lead_username: '', status: 'active' })}>+ New Entity</button></div>
      {error && <div className="mb-3"><ErrorState message={error} /></div>}
      <div className="mb-4 grid gap-2 rounded-xl bg-slate-50 p-3 sm:grid-cols-[1fr_1fr_auto]"><select aria-label="Project to move" value={projectMove.project_id} onChange={event => setProjectMove({ ...projectMove, project_id: event.target.value })} className={inputCls + ' py-1.5 text-xs'}><option value="">Choose project</option>{projects.map(project => <option key={project.id} value={project.id}>{project.id} · {project.name}</option>)}</select><select aria-label="Target entity" value={projectMove.entity_id} onChange={event => setProjectMove({ ...projectMove, entity_id: event.target.value })} className={inputCls + ' py-1.5 text-xs'}><option value="">No entity</option>{(rows || []).filter(row => row.status === 'active').map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select><button type="button" className={secondaryCls} disabled={!projectMove.project_id} onClick={() => moveProject()}>Move project</button></div>
      {!rows ? <LoadingState /> : rows.length === 0 ? <EmptyState>No entities yet.</EmptyState> : <div className="overflow-x-auto"><table className="w-full min-w-[600px] text-xs"><thead><tr className="border-b text-left text-[10px] uppercase text-slate-400"><th className="px-2 py-2">Entity</th><th>Parent</th><th>Lead</th><th>Scope</th><th>Status</th><th /></tr></thead><tbody>{rows.map(row => <tr key={row.id} className="border-b border-slate-100"><td className="px-2 py-2 font-bold">{row.name}<div className="text-[10px] font-normal text-slate-400">{row.code || row.id}</div></td><td>{rows.find(parent => parent.id === row.parent_id)?.name || '—'}</td><td>{row.lead_username || '—'}</td><td>{row.child_count} children · {row.project_count} projects</td><td>{row.status}</td><td className="text-right"><RowActionMenu label={`Actions for ${row.name}`} actions={[{ label: 'Edit', icon: Pencil, onClick: () => setEdit({ ...row }) }, { label: 'Move entity', icon: FolderInput, onClick: () => setMove({ ...row }) }, { label: row.status === 'active' ? 'Archive' : 'Restore', icon: Archive, onClick: () => api('/entities', 'POST', { ...row, status: row.status === 'active' ? 'archived' : 'active' }).then(load).catch(reason => setError(errorText(reason))) }, { label: 'Delete', icon: Trash2, destructive: true, divider: true, onClick: () => api('/entities/delete', 'POST', { id: row.id }).then(load).catch(reason => setError(errorText(reason))) }]} /></td></tr>)}</tbody></table></div>}
      {edit && <Modal title={edit.id ? 'Edit entity' : 'New entity'} onClose={() => setEdit(null)} footer={<><button type="button" className={secondaryCls} onClick={() => setEdit(null)}>Cancel</button><button type="button" className={buttonCls} disabled={!edit.name?.trim()} onClick={save}>Save</button></>}><TextField label="Name *" required value={edit.name || ''} onChange={value => setEdit({ ...edit, name: value })} /><TextField label="Code" value={edit.code || ''} onChange={value => setEdit({ ...edit, code: value })} /><FormField label="Parent entity"><select value={edit.parent_id || ''} onChange={event => setEdit({ ...edit, parent_id: event.target.value })} className={inputCls + ' py-1.5 text-xs'}><option value="">None</option>{(rows || []).filter(row => row.id !== edit.id).map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></FormField><FormField label="Entity lead"><UserSelect value={edit.lead_username || ''} onChange={value => setEdit({ ...edit, lead_username: value })} /></FormField></Modal>}
      {move && <Modal title={`Move ${move.name}`} onClose={() => setMove(null)} footer={<><button type="button" className={secondaryCls} onClick={() => setMove(null)}>Cancel</button><button type="button" className={buttonCls} onClick={() => moveEntity()}>Move</button></>}><FormField label="New parent"><select value={move.parent_id || ''} onChange={event => setMove({ ...move, parent_id: event.target.value })} className={inputCls}><option value="">None</option>{(rows || []).filter(row => row.id !== move.id).map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></FormField></Modal>}
      {confirmMove && <ConfirmDialog title="Confirm move" message="This entity or project has existing links. Move it anyway?" onCancel={() => setConfirmMove(null)} onConfirm={() => confirmMove.projectMove ? moveProject(true) : moveEntity(true)} />}
    </Card>
  );
}

function ProgramsTab({ onManageMapping }: { onManageMapping: () => void }) {
  const toast = useToast();
  const [rows, setRows] = useState<any[] | null>(null);
  const [edit, setEdit] = useState<any | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api<any[]>('/programs').then(setRows).catch(reason => setError(errorText(reason))), []);
  useEffect(() => { load(); }, [load]);
  const save = async () => {
    try {
      await api(edit.id ? '/programs/update' : '/programs/add', 'POST', edit);
      setEdit(null);
      toast.push('success', 'Program saved');
      load();
    } catch (reason) { setError(errorText(reason)); }
  };
  return (
    <Card className="p-4"><div className="mb-3 flex items-center gap-2"><h3 className="text-sm font-bold text-navy">Programs</h3><span className="flex-1" /><button type="button" className={buttonCls} onClick={() => setEdit({ name: '', code: '', description: '', owner: '', customer_id: '', status: 'active' })}>+ New Program</button></div>{error && <div className="mb-3"><ErrorState message={error} /></div>}{!rows ? <LoadingState /> : <div className="overflow-x-auto"><table className="w-full min-w-[620px] text-xs"><thead><tr className="border-b text-left text-[10px] uppercase text-slate-400"><th className="px-2 py-2">Program</th><th>Owner</th><th>Projects</th><th>Status</th><th /></tr></thead><tbody>{rows.map(row => <tr key={row.id} className="border-b border-slate-100"><td className="px-2 py-2 font-bold">{row.name}<div className="text-[10px] font-normal text-slate-400">{row.id}</div></td><td>{row.owner || '—'}</td><td>{row.project_count}</td><td>{row.status}</td><td className="text-right"><RowActionMenu label={`Actions for ${row.name}`} actions={[{ label: 'Edit', icon: Pencil, onClick: () => setEdit({ ...row }) }, { label: 'Manage mapped projects', icon: FolderInput, onClick: onManageMapping }, { label: row.status === 'active' ? 'Archive' : 'Restore', icon: Archive, onClick: () => api('/programs/update', 'POST', { id: row.id, status: row.status === 'active' ? 'archived' : 'active' }).then(load).catch(reason => setError(errorText(reason))) }]} /></td></tr>)}</tbody></table></div>}
      {edit && <Modal title={edit.id ? 'Edit program' : 'New program'} onClose={() => setEdit(null)} footer={<><button type="button" className={secondaryCls} onClick={() => setEdit(null)}>Cancel</button><button type="button" className={buttonCls} disabled={!edit.name?.trim()} onClick={save}>Save</button></>}><TextField label="Name *" required value={edit.name || ''} onChange={value => setEdit({ ...edit, name: value })} /><TextField label="Code" value={edit.code || ''} onChange={value => setEdit({ ...edit, code: value })} /><FormField label="Description"><textarea rows={3} value={edit.description || ''} onChange={event => setEdit({ ...edit, description: event.target.value })} className={inputCls} /></FormField><FormField label="Program owner"><UserSelect value={edit.owner || ''} onChange={value => setEdit({ ...edit, owner: value })} /></FormField><FormField label="Customer"><CustomerSelect value={edit.customer_id || ''} onChange={value => setEdit({ ...edit, customer_id: value })} /></FormField></Modal>}
    </Card>
  );
}

function ContractsTab() {
  const toast = useToast();
  const [rows, setRows] = useState<any[] | null>(null);
  const [edit, setEdit] = useState<any | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api<any[]>('/contracts').then(setRows).catch(reason => setError(errorText(reason))), []);
  useEffect(() => { load(); }, [load]);
  return (
    <Card className="p-4"><div className="mb-3 flex items-center gap-2"><h3 className="text-sm font-bold text-navy">Contracts</h3><span className="flex-1" /><button type="button" className={buttonCls} onClick={() => setEdit({ name: '', currency: 'SEK', status: 'active', allow_pdf_attachment: 1, is_default: 0, customer_id: '', worker_name: '', client_contact_name: '', supplier_contact_name: '', time_reporter_name: '' })}>+ New Contract</button></div>{error && <div className="mb-3"><ErrorState message={error} /></div>}{!rows ? <LoadingState /> : rows.length === 0 ? <EmptyState>No contracts yet.</EmptyState> : <div className="overflow-x-auto"><table className="w-full min-w-[700px] text-xs"><thead><tr className="border-b text-left text-[10px] uppercase text-slate-400"><th className="px-2 py-2">Contract</th><th>Client</th><th>Rate</th><th>Budget</th><th>Status</th><th /></tr></thead><tbody>{rows.map(row => <tr key={row.id} className="border-b border-slate-100"><td className="px-2 py-2 font-bold">{row.name}<div className="text-[10px] font-normal text-slate-400">{row.id}</div></td><td>{row.client_name || '—'}</td><td>{row.default_hourly_rate} {row.currency}/h</td><td>{Number(row.total_budget || 0).toLocaleString()} {row.currency}</td><td>{row.status}</td><td className="text-right"><RowActionMenu label={`Actions for ${row.name}`} actions={[{ label: 'Edit', icon: Pencil, onClick: () => setEdit({ ...row }) }, { label: row.status === 'active' ? 'Archive' : 'Restore', icon: Archive, onClick: () => api(`/contracts/${row.id}/status`, 'POST', { status: row.status === 'active' ? 'archived' : 'active' }).then(load).catch(reason => setError(errorText(reason))) }]} /></td></tr>)}</tbody></table></div>}
      {edit && <ContractSettings key={edit.id || 'new'} contract={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); toast.push('success', 'Contract saved'); load(); }} />}
    </Card>
  );
}

function MappingTab() {
  const toast = useToast();
  const [programs, setPrograms] = useState<any[]>([]);
  const [projects, setProjects] = useState<any[]>([]);
  const [programId, setProgramId] = useState('');
  const [projectId, setProjectId] = useState('');
  const [confirm, setConfirm] = useState<any | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    Promise.all([api<any[]>('/programs'), api<any>('/program')]).then(([programData, projectData]) => {
      setPrograms(programData);
      setProjects(projectData.projects || []);
      setProgramId(current => current || programData[0]?.id || '');
    }).catch(reason => setError(errorText(reason)));
  }, []);
  useEffect(() => { load(); }, [load]);
  const assign = async (confirmation = false) => {
    try {
      await api('/programs/projects', 'POST', { program_id: programId, project_ids: [projectId], confirm_move: confirmation });
      setConfirm(null);
      setProjectId('');
      toast.push('success', 'Mapping saved');
      load();
    } catch (reason) {
      if (reason instanceof ApiError && reason.data?.conflict) setConfirm(reason.data);
      else setError(errorText(reason));
    }
  };
  const selected = programs.find(program => program.id === programId);
  return (
    <Card className="p-4"><h3 className="text-sm font-bold text-navy">Program–Project Mapping</h3><p className="mb-3 text-[11px] text-slate-500">Moves are checked for conflicts before any existing mapping changes.</p>{error && <div className="mb-3"><ErrorState message={error} /></div>}<div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]"><select aria-label="Target program" value={programId} onChange={event => setProgramId(event.target.value)} className={inputCls + ' py-1.5 text-xs'}>{programs.map(program => <option key={program.id} value={program.id}>{program.name}</option>)}</select><select aria-label="Project to map" value={projectId} onChange={event => setProjectId(event.target.value)} className={inputCls + ' py-1.5 text-xs'}><option value="">Choose project</option>{projects.map(project => <option key={project.id} value={project.id}>{project.id} · {project.name}</option>)}</select><button type="button" className={buttonCls} disabled={!programId || !projectId} onClick={() => assign()}>Assign</button></div><div className="mt-4 space-y-2">{(selected?.project_ids || []).map((id: string) => { const project = projects.find(item => item.id === id); return <div key={id} className="flex items-center gap-2 rounded-xl border border-slate-100 px-3 py-2 text-xs"><span className="font-semibold">{project?.name || id}</span><span className="text-slate-400">{id}</span><span className="flex-1" /><button type="button" className={secondaryCls} onClick={async () => { try { await api('/kanban/move-project-program', 'POST', { project_id: id, target_program_id: null }); load(); } catch (reason) { setError(errorText(reason)); } }}>Unassign</button></div>; })}{(selected?.project_ids || []).length === 0 && <EmptyState>No projects mapped to this program.</EmptyState>}</div>{confirm && <ConfirmDialog title="Move project mapping?" message={`${projectId} already has a program mapping. Move it to ${selected?.name}?`} onCancel={() => setConfirm(null)} onConfirm={() => assign(true)} />}</Card>
  );
}

const USER_TYPES = ['admin', 'program_manager', 'consultant', 'client_stakeholder', 'viewer'];
const PERMISSIONS = ['can_time_report', 'can_approve_time', 'can_expenses', 'can_manage_contracts', 'can_manage_customers', 'can_edit_work'];

function UsersTab() {
  const toast = useToast();
  const { state } = useHub();
  const [rows, setRows] = useState<any[] | null>(null);
  const [edit, setEdit] = useState<any | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api<any[]>('/users').then(setRows).catch(reason => setError(errorText(reason))), []);
  useEffect(() => { load(); }, [load]);
  const save = async () => {
    const username = edit.username;
    const existing = Boolean(username && rows?.some(row => row.username === username));
    try {
      await api(existing ? '/users/update' : '/users/add', 'POST', edit);
      if (existing && username === state.me?.username) {
        window.dispatchEvent(new Event('hub:me-changed'));
        window.dispatchEvent(new Event('hub:menu-changed'));
      }
      setEdit(null);
      toast.push('success', 'User saved');
      load();
    } catch (reason) { setError(errorText(reason)); }
  };
  const isNew = edit && !rows?.some(row => row.username === edit.username);
  return (
    <Card className="p-4"><div className="mb-3 flex items-center gap-2"><h3 className="text-sm font-bold text-navy">Users & Roles</h3><span className="flex-1" /><button type="button" className={buttonCls} onClick={() => setEdit({ username: '', first_name: '', last_name: '', employer_company: '', employer_entity_id: '', email: '', password: '', user_type: 'consultant', can_time_report: true, can_approve_time: false, can_expenses: true, can_manage_contracts: false, can_manage_customers: false, can_edit_work: true })}>+ New User</button></div>{error && <div className="mb-3"><ErrorState message={error} /></div>}{!rows ? <LoadingState /> : <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-xs"><thead><tr className="border-b text-left text-[10px] uppercase text-slate-400"><th className="px-2 py-2">User</th><th>Type</th><th>Role</th><th>Email</th><th>Employer</th><th /></tr></thead><tbody>{rows.map(row => <tr key={row.username} className="border-b border-slate-100"><td className="px-2 py-2 font-bold">{row.name}<div className="text-[10px] font-normal text-slate-400">{row.username}</div></td><td>{row.user_type}</td><td>{row.role}</td><td>{row.email || '—'}</td><td>{row.employer_company || '—'}</td><td className="text-right"><RowActionMenu label={`Actions for ${row.name}`} actions={[{ label: 'Edit user and capabilities', icon: Pencil, onClick: () => setEdit({ ...row }) }]} /></td></tr>)}</tbody></table></div>}
      {edit && <Modal title={isNew ? 'New user' : `Edit ${edit.name}`} onClose={() => setEdit(null)} wide footer={<><button type="button" className={secondaryCls} onClick={() => setEdit(null)}>Cancel</button><button type="button" className={buttonCls} disabled={!edit.username || !edit.first_name?.trim() || !edit.last_name?.trim() || (isNew && String(edit.password || '').length < 4)} onClick={save}>Save</button></>}><div className="grid gap-3 sm:grid-cols-2"><TextField label="Username *" required value={edit.username || ''} onChange={value => setEdit({ ...edit, username: value })} /><TextField label="First name *" required value={edit.first_name || ''} onChange={value => setEdit({ ...edit, first_name: value })} /><TextField label="Last name *" required value={edit.last_name || ''} onChange={value => setEdit({ ...edit, last_name: value })} /><TextField label="Email" type="email" value={edit.email || ''} onChange={value => setEdit({ ...edit, email: value })} />{isNew && <TextField label="Temporary password *" type="password" required value={edit.password || ''} onChange={value => setEdit({ ...edit, password: value })} />}<FormField label="User type"><select value={edit.user_type || 'consultant'} onChange={event => setEdit({ ...edit, user_type: event.target.value })} className={inputCls + ' py-1.5 text-xs'}>{USER_TYPES.map(type => <option key={type}>{type}</option>)}</select></FormField></div><div className="mt-3"><FormField label="Employer / Payroll Company"><EmployerSelect company={edit.employer_company || ''} entityId={edit.employer_entity_id || ''} onChange={(company, entityId) => setEdit({ ...edit, employer_company: company, employer_entity_id: entityId })} /></FormField></div><fieldset className="mt-3"><legend className="mb-2 text-[11px] font-semibold text-slate-500">Capabilities</legend><div className="grid gap-2 sm:grid-cols-2">{PERMISSIONS.map(permission => <label key={permission} className="flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" checked={Boolean(edit[permission])} onChange={event => setEdit({ ...edit, [permission]: event.target.checked })} />{permission.replace(/^can_/, '').replace(/_/g, ' ')}</label>)}</div></fieldset></Modal>}
    </Card>
  );
}

function RoleMenusTab() {
  const toast = useToast();
  const [userType, setUserType] = useState('consultant');
  const [config, setConfig] = useState<any | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setConfig(null);
    setError('');
    api<any>(`/admin/role-menus?user_type=${encodeURIComponent(userType)}`).then(setConfig).catch(reason => setError(errorText(reason)));
  }, [userType]);
  useEffect(() => { load(); }, [load]);
  const update = (kind: 'sidebar_items' | 'settings_submenus', id: string, patch: any) => setConfig((current: any) => ({ ...current, [kind]: current[kind].map((item: any) => item.id === id ? { ...item, ...patch } : item) }));
  const move = (kind: 'sidebar_items' | 'settings_submenus', index: number, offset: number) => setConfig((current: any) => {
    const items = [...current[kind]];
    const target = index + offset;
    if (target < 0 || target >= items.length) return current;
    [items[index], items[target]] = [items[target], items[index]];
    return { ...current, [kind]: items };
  });
  const save = async () => {
    try {
      await api('/admin/role-menus', 'POST', { user_type: userType, sidebar_items: config.sidebar_items, settings_submenus: config.settings_submenus });
      window.dispatchEvent(new Event('hub:menu-changed'));
      toast.push('success', 'Role menus saved');
    } catch (reason) { setError(errorText(reason)); }
  };
  const renderItems = (kind: 'sidebar_items' | 'settings_submenus') => (config?.[kind] || []).map((item: any, index: number, items: any[]) => <div key={item.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-100 px-3 py-2 text-xs"><span className="flex"><button type="button" aria-label={`Move ${item.label} up`} disabled={index === 0} onClick={() => move(kind, index, -1)} className="rounded p-1 text-slate-500 disabled:opacity-30"><ArrowUp size={13} /></button><button type="button" aria-label={`Move ${item.label} down`} disabled={index === items.length - 1} onClick={() => move(kind, index, 1)} className="rounded p-1 text-slate-500 disabled:opacity-30"><ArrowDown size={13} /></button></span><span className="min-w-36 flex-1 font-bold">{item.label}<span className="ml-1 font-normal text-slate-400">({item.id})</span></span><label className="flex items-center gap-1 text-[11px]"><input type="checkbox" checked={item.visible !== false} onChange={event => update(kind, item.id, { visible: event.target.checked })} />Visible</label>{kind === 'sidebar_items' && <label className="flex items-center gap-1 text-[11px]"><input type="checkbox" checked={Boolean(item.pinned)} onChange={event => update(kind, item.id, { pinned: event.target.checked })} />Pinned</label>}</div>);
  return (
    <Card className="p-4"><div className="mb-3 flex flex-wrap items-center gap-2"><div><h3 className="text-sm font-bold text-navy">Role Menus & Sub-Menus</h3><p className="text-[11px] text-slate-500">Configure both sidebar entries and Settings tiles for each user type</p></div><span className="flex-1" /><select aria-label="User type" value={userType} onChange={event => setUserType(event.target.value)} className={inputCls + ' w-auto py-1.5 text-xs'}>{USER_TYPES.map(type => <option key={type}>{type}</option>)}</select><button type="button" className={secondaryCls} onClick={async () => { await api('/admin/role-menus', 'POST', { user_type: userType, reset: true }); load(); }}>Reset</button><button type="button" className={buttonCls} disabled={!config} onClick={save}>Save role menus</button></div>{error && <ErrorState message={error} />}{!config && !error ? <LoadingState /> : config && <div className="grid gap-4 lg:grid-cols-2"><section><h4 className="mb-2 text-xs font-bold text-navy">Sidebar items</h4><div className="space-y-1.5">{renderItems('sidebar_items')}</div></section><section><h4 className="mb-2 text-xs font-bold text-navy">Settings tiles</h4><div className="space-y-1.5">{renderItems('settings_submenus')}</div></section></div>}</Card>
  );
}

function BillingDefaults() {
  const toast = useToast();
  const [values, setValues] = useState<Record<string, string> | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api<any>('/settings').then(settings => {
      const next: Record<string, string> = { billing_default_currency: 'SEK', billing_pdf_max_mb: '5', allow_shared_projects: '0', billing_default_worker_name: '', billing_default_time_reporter_name: '', billing_default_notice_text: '' };
      (settings.program_settings || []).forEach((item: any) => { if (item.key in next) next[item.key] = item.value; });
      setValues(next);
    }).catch(reason => setError(errorText(reason)));
  }, []);
  const save = async () => {
    if (!values) return;
    try {
      await Promise.all(Object.entries(values).map(([key, value]) => api('/settings/set', 'POST', { key, value })));
      toast.push('success', 'Billing defaults saved');
    } catch (reason) { setError(errorText(reason)); }
  };
  if (!values) return error ? <ErrorState message={error} /> : <LoadingState />;
  return (
    <Card className="p-4"><h3 className="mb-3 text-sm font-bold text-navy">Billing Defaults</h3>{error && <div className="mb-3"><ErrorState message={error} /></div>}<div className="grid gap-3 sm:grid-cols-2"><FormField label="Default currency"><select value={values.billing_default_currency} onChange={event => setValues({ ...values, billing_default_currency: event.target.value })} className={inputCls}>{['SEK', 'EUR', 'USD', 'NOK', 'DKK'].map(currency => <option key={currency}>{currency}</option>)}</select></FormField><TextField label="PDF maximum MB" type="number" value={values.billing_pdf_max_mb} onChange={value => setValues({ ...values, billing_pdf_max_mb: value })} /><FormField label="Default worker"><UserSelect value={values.billing_default_worker_name} onChange={value => setValues({ ...values, billing_default_worker_name: value })} /></FormField><FormField label="Default time reporter"><UserSelect onlyTimeReporters value={values.billing_default_time_reporter_name} onChange={value => setValues({ ...values, billing_default_time_reporter_name: value })} /></FormField></div><FormField label="Default notice"><textarea rows={3} value={values.billing_default_notice_text} onChange={event => setValues({ ...values, billing_default_notice_text: event.target.value })} className={inputCls + ' mt-3'} /></FormField><label className="mt-3 flex items-center gap-2 text-xs"><input type="checkbox" checked={values.allow_shared_projects === '1'} onChange={event => setValues({ ...values, allow_shared_projects: event.target.checked ? '1' : '0' })} />Allow projects in multiple programs</label><button type="button" className={buttonCls + ' mt-4'} onClick={save}>Save billing defaults</button></Card>
  );
}

function DisplayTab() {
  const toast = useToast();
  const [preferences, setPreferences] = useState<Preferences | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { api<Preferences>('/preferences').then(setPreferences).catch(reason => setError(errorText(reason))); }, []);
  const save = async (next: Preferences) => {
    try {
      await api('/preferences', 'POST', next);
      setPreferences(next);
      applyPreferences(next);
      window.dispatchEvent(new Event('hub:preferences-changed'));
      toast.push('success', 'Display preferences saved');
    } catch (reason) { setError(errorText(reason)); }
  };
  if (!preferences) return error ? <ErrorState message={error} /> : <LoadingState />;
  const dashboard: any = preferences.dashboard_config || {};
  const updateDashboard = (patch: any) => save({ ...preferences, dashboard_config: { ...dashboard, ...patch } });
  return (
    <Card className="space-y-5 p-4"><div><h3 className="text-sm font-bold text-navy">Display & Theme</h3><p className="text-[11px] text-slate-500">Preferences are stored per user through /api/preferences.</p></div>{error && <ErrorState message={error} />}
      <section><h4 className="mb-2 text-xs font-bold text-navy">Appearance</h4><div className="flex flex-wrap gap-2">{(['light', 'dark', 'system'] as const).map(mode => <button type="button" key={mode} aria-pressed={preferences.theme_mode === mode} onClick={() => save({ ...preferences, theme_mode: mode })} className={cn('rounded-xl border px-4 py-2 text-xs font-bold', preferences.theme_mode === mode ? 'bg-navy text-white' : 'bg-white text-slate-600')}>{mode === 'light' ? 'Light Frosted' : mode === 'dark' ? 'Dark Liquid Glass' : 'System Auto'}</button>)}</div></section>
      <section><h4 className="mb-2 text-xs font-bold text-navy">Background</h4><div className="flex flex-wrap gap-2">{['icy_blue', 'nordic_mist', 'midnight_ocean', 'warm_sand', 'minimal_slate', 'unsplash_subtle'].map(background => <button type="button" key={background} aria-pressed={preferences.background_preset === background} onClick={() => save({ ...preferences, background_preset: background })} className={cn('rounded-full border px-3 py-1.5 text-[11px] font-bold capitalize', preferences.background_preset === background ? 'bg-navy text-white' : 'bg-white text-slate-600')}>{background.replace(/_/g, ' ')}</button>)}</div></section>
      <section><h4 className="mb-2 text-xs font-bold text-navy">Glass intensity</h4><div className="flex flex-wrap gap-2">{(['subtle', 'balanced', 'deep'] as const).map(intensity => <button type="button" key={intensity} aria-pressed={preferences.glass_intensity === intensity} onClick={() => save({ ...preferences, glass_intensity: intensity })} className={cn('rounded-full border px-3 py-1.5 text-[11px] font-bold capitalize', preferences.glass_intensity === intensity ? 'bg-navy text-white' : 'bg-white text-slate-600')}>{intensity}</button>)}</div></section>
      <section className="grid gap-3 sm:grid-cols-2"><label className="flex items-center gap-2 text-xs sm:col-span-2"><input type="checkbox" checked={dashboard.unsplash_enabled !== false} onChange={event => updateDashboard({ unsplash_enabled: event.target.checked })} />Use a daily Unsplash welcome photo</label><label className="flex items-center gap-2 text-xs sm:col-span-2"><input type="checkbox" checked={dashboard.unsplash_daily_rotate !== false} onChange={event => updateDashboard({ unsplash_daily_rotate: event.target.checked })} />Rotate the photo daily</label><FormField label="Photo collection"><select value={dashboard.unsplash_category || 'nordic'} onChange={event => updateDashboard({ unsplash_category: event.target.value })} className={inputCls}>{['nordic', 'coastal', 'mountains', 'architecture', 'minimal'].map(category => <option key={category}>{category}</option>)}</select></FormField><TextField label="Pinned photo index" type="number" value={String(dashboard.unsplash_pinned_index || 0)} onChange={value => updateDashboard({ unsplash_pinned_index: Number(value) })} /><div className="sm:col-span-2"><TextField label="Custom HTTPS photo URL" type="url" value={dashboard.unsplash_custom_url || ''} onChange={value => setPreferences({ ...preferences, dashboard_config: { ...dashboard, unsplash_custom_url: value } })} /><button type="button" className={secondaryCls + ' mt-2'} onClick={() => updateDashboard({ unsplash_custom_url: dashboard.unsplash_custom_url || '' })}>Save custom photo</button></div></section>
      {preferences.unsplash_photo && <figure className="overflow-hidden rounded-xl border border-slate-200"><img src={preferences.unsplash_photo.url} alt="Selected Unsplash welcome background" className="h-36 w-full object-cover" /><figcaption className="bg-slate-50 px-3 py-2 text-[10px] text-slate-500">Photo: {preferences.unsplash_photo.photographer} / Unsplash</figcaption></figure>}
    </Card>
  );
}

const TILE_ICONS: Record<string, React.ElementType> = {
  customers: Building2,
  industries: Factory,
  entities: Map,
  programs: Layers,
  contracts: FileText,
  mapping: Link2,
  users: Users,
  role_menus: SlidersHorizontal,
  display: Palette,
  billing: Coins,
  mail: Mail,
  mistral: Sparkles,
};

export default function SettingsView() {
  const [submenus, setSubmenus] = useState<any[] | null>(null);
  const [sub, setSub] = useState<string | null>(null);
  const [customerRoute, setCustomerRoute] = useState<{ id: string; addPerson: boolean } | null>(null);
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    const load = () => api<any>('/menu-config').then(data => { if (active) setSubmenus(data.settings_submenus || []); }).catch(reason => { if (active) { setError(errorText(reason)); setSubmenus([]); } });
    const openSub = (event: Event) => {
      const next = (event as CustomEvent<string | null>).detail;
      setSub(next || null);
      setCustomerRoute(null);
      setQuery('');
    };
    const openCustomer = (event: Event) => {
      const detail = (event as CustomEvent<{ id: string; addPerson?: boolean } | string>).detail;
      const route = typeof detail === 'string' ? { id: detail, addPerson: false } : detail;
      if (route?.id) {
        setSub('customers');
        setCustomerRoute({ id: route.id, addPerson: Boolean(route.addPerson) });
        setQuery('');
      }
    };
    load();
    window.addEventListener('hub:menu-changed', load);
    window.addEventListener('hub:me-changed', load);
    window.addEventListener('hub:modules-changed', load);
    window.addEventListener('hub:open-settings', openSub);
    window.addEventListener('hub:open-customer', openCustomer);
    return () => {
      active = false;
      window.removeEventListener('hub:menu-changed', load);
      window.removeEventListener('hub:me-changed', load);
      window.removeEventListener('hub:modules-changed', load);
      window.removeEventListener('hub:open-settings', openSub);
      window.removeEventListener('hub:open-customer', openCustomer);
    };
  }, []);
  useEffect(() => {
    if (!sub) {
      publishBreadcrumb(null);
      return;
    }
    const selected = (submenus || []).find(tile => tile.id === sub);
    publishBreadcrumb({
      items: [
        { label: 'Settings', view: 'settings', onClick: () => { setSub(null); setCustomerRoute(null); } },
        { label: selected?.label || sub, view: 'settings', onClick: () => { setSub(sub); setCustomerRoute(null); } },
      ],
      backLabel: customerRoute ? 'Customers' : 'Settings',
      onBack: () => customerRoute ? setCustomerRoute(null) : setSub(null),
    });
  }, [sub, customerRoute, submenus]);
  if (sub) {
    return <div className="w-full min-w-0">
      {sub === 'customers' && (customerRoute ? <CustomerCardView key={`${customerRoute.id}:${customerRoute.addPerson ? 'add' : 'view'}`} customerId={customerRoute.id} initialAddPerson={customerRoute.addPerson} onBack={() => setCustomerRoute(null)} /> : <CustomersTab onOpenCustomer={(id, addPerson = false) => setCustomerRoute({ id, addPerson })} />)}
      {sub === 'industries' && <IndustriesTab />}{sub === 'entities' && <EntitiesTab />}{sub === 'programs' && <ProgramsTab onManageMapping={() => setSub('mapping')} />}{sub === 'contracts' && <ContractsTab />}{sub === 'mapping' && <MappingTab />}{sub === 'users' && <UsersTab />}{sub === 'role_menus' && <RoleMenusTab />}{sub === 'display' && <DisplayTab />}{sub === 'billing' && <BillingDefaults />}{sub === 'mail' && <MailSettings />}{sub === 'mistral' && <MistralSettings />}
    </div>;
  }
  const visible = (submenus || []).filter(tile => tile.visible !== false && (!query || `${tile.label} ${tile.subtitle} ${tile.group_name}`.toLowerCase().includes(query.toLowerCase())));
  const groups = Array.from(new Set(visible.map(tile => tile.group_name).filter(Boolean)));
  return (
    <div className="w-full"><div className="mb-4 flex flex-wrap items-center gap-2"><div><h2 className="text-lg font-bold text-navy">Settings</h2><p className="text-[11px] text-slate-500">Organization, access, navigation, display, and system</p></div><span className="flex-1" /><input aria-label="Search settings" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search settings…" className={inputCls + ' w-full py-1.5 text-xs sm:w-56'} /></div>{error && <div className="mb-3"><ErrorState message={error} /></div>}{!submenus ? <LoadingState /> : groups.map(group => { const tiles = visible.filter(tile => tile.group_name === group); return <section key={group} className="mb-5 w-full"><h3 className="mb-2 text-[10px] font-bold uppercase tracking-widest text-slate-400">{group}</h3><div className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">{tiles.map(tile => { const Icon = TILE_ICONS[tile.icon_key] || Layers; return <button type="button" key={tile.id} onClick={() => { setSub(tile.id); setCustomerRoute(null); }} className="glass-panel group flex w-full min-w-0 items-center gap-3 rounded-2xl p-4 text-left hover:border-blue-300 hover:shadow-md"><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[13px] bg-navy text-white"><Icon size={20} aria-hidden="true" /></span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-bold text-navy">{tile.label}</span><span className="block truncate text-[11px] text-slate-500">{tile.subtitle}</span></span><span aria-hidden="true" className="text-slate-400 transition group-hover:translate-x-0.5">→</span></button>; })}</div></section>; })}{submenus && visible.length === 0 && <EmptyState>No settings tiles match this role or search.</EmptyState>}</div>
  );
}
