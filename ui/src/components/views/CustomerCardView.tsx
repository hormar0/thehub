import { useCallback, useEffect, useRef, useState } from 'react';
import { Archive, Building2, Clock3, FileText, Image as ImageIcon, Link2, Mail, Pencil, Phone, Plus, RefreshCw, RotateCcw, Star, Trash2, Unlink, Upload, UserPlus, Users } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { useHub } from '../../store/HubContext';
import { cn, formatStatus } from '../../utils';
import { Card, EmptyState, ErrorState, LoadingState, inputCls } from '../ui';
import { ConfirmDialog, FormField, Modal, useToast } from '../Dialog';
import RowActionMenu, { ActionMenu } from '../RowActionMenu';
import UserSelect from '../UserSelect';
import IndustrySelect from '../IndustrySelect';
import LinkedWorkModal, { type LinkedWorkKind } from '../LinkedWorkModal';
import { publishBreadcrumb } from '../BreadcrumbBar';

const buttonCls = 'rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40';
const secondaryCls = 'rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 disabled:opacity-40';
const smallInputCls = inputCls + ' py-1.5 text-xs';
const errorText = (reason: unknown) => reason instanceof ApiError ? String(reason.data?.error || reason.message) : String(reason);
const sourceLabels: Record<string, string> = { wikidata: 'Wikidata', website: 'Website', favicon: 'Favicon', wikipedia: 'Wikipedia', upload: 'Uploaded' };
const CUSTOMER_READ_ONLY_MESSAGE = "Read-only access — Customer management is not enabled for your user type. Ask an Admin to enable 'Manage Customers' in Settings → Users.";

function initials(name: string) {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : parts[0][1] || '')).toUpperCase();
}

function LogoTile({ src, name }: { src: string; name: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  return (
    <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl border border-slate-200/80 bg-white/95 p-2 shadow-sm sm:h-24 sm:w-24">
      {src && !failed ? <img src={src} alt={`${name} logo`} className="h-full w-full object-contain" onError={() => setFailed(true)} /> : <span className="text-xl font-extrabold text-[#1e293b] sm:text-2xl">{initials(name)}</span>}
    </div>
  );
}

function TextField({ label, value, onChange, type = 'text', required = false }: { label: string; value: string; onChange: (value: string) => void; type?: string; required?: boolean }) {
  return <FormField label={label}><input aria-label={label} type={type} required={required} value={value} onChange={event => onChange(event.target.value)} className={smallInputCls} /></FormField>;
}

function newPerson() {
  return { name: '', role_title: '', department: '', email: '', phone: '', notes: '', user_username: '', is_primary: false, grant_hub_access: false, username: '', user_type: 'client_stakeholder', password: '' };
}

export default function CustomerCardView({ customerId, onBack, initialAddPerson = false }: { customerId: string; onBack: () => void; initialAddPerson?: boolean }) {
  const toast = useToast();
  const { state } = useHub();
  const me = state.me;
  const canManageCustomers = Boolean(me?.role === 'admin' || me?.user_type === 'admin' || me?.permissions?.can_manage_customers);
  const isAdmin = Boolean(me?.role === 'admin' || me?.user_type === 'admin');
  const [customer, setCustomer] = useState<any | null>(null);
  const [tab, setTab] = useState<'contacts' | 'profile' | 'links' | 'notes'>('contacts');
  const [linkedWork, setLinkedWork] = useState<{ kind: LinkedWorkKind; mode: 'create' | 'link' } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [profileEdit, setProfileEdit] = useState<any | null>(null);
  const [profileError, setProfileError] = useState('');
  const [archiveConfirm, setArchiveConfirm] = useState(false);
  const [logoOpen, setLogoOpen] = useState(false);
  const [logoData, setLogoData] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [logoPreview, setLogoPreview] = useState('');
  const [logoReset, setLogoReset] = useState(false);
  const [logoError, setLogoError] = useState('');
  const [personEdit, setPersonEdit] = useState<any | null>(null);
  const [personError, setPersonError] = useState('');
  const [hubUsers, setHubUsers] = useState<any[]>([]);
  const [removeContact, setRemoveContact] = useState<any | null>(null);
  const [grantContact, setGrantContact] = useState<any | null>(null);
  const [grantForm, setGrantForm] = useState({ username: '', user_type: 'client_stakeholder', password: '' });
  const [grantError, setGrantError] = useState('');
  const [unlinkContact, setUnlinkContact] = useState<any | null>(null);
  const initialAddHandled = useRef('');
  const personOpen = Boolean(personEdit);

  const load = useCallback(async () => {
    try {
      const result = await api<any>(`/customers/${encodeURIComponent(customerId)}`);
      setCustomer(result);
      setError('');
    } catch (reason) { setError(errorText(reason)); }
  }, [customerId]);

  useEffect(() => { setCustomer(null); setTab('contacts'); load(); }, [load]);

  useEffect(() => {
    if (!customer) return;
    publishBreadcrumb({
      items: [
        { label: 'Settings', view: 'settings', onClick: () => window.dispatchEvent(new CustomEvent('hub:open-settings', { detail: null })) },
        { label: 'Customers', view: 'settings', onClick: () => window.dispatchEvent(new CustomEvent('hub:open-settings', { detail: 'customers' })) },
        { label: customer.name },
      ],
      backLabel: 'Customers',
      onBack,
    });
  }, [customer, onBack]);

  const openPerson = useCallback((contact?: any) => {
    if (!canManageCustomers) return;
    setPersonError('');
    setPersonEdit(contact ? { ...contact, is_primary: Boolean(contact.is_primary), grant_hub_access: false, username: '', user_type: 'client_stakeholder', password: '' } : newPerson());
  }, [canManageCustomers]);

  useEffect(() => {
    if (!initialAddPerson) {
      initialAddHandled.current = '';
      return;
    }
    if (customer && canManageCustomers && initialAddHandled.current !== customerId) {
      initialAddHandled.current = customerId;
      openPerson();
    }
  }, [customer, customerId, initialAddPerson, openPerson, canManageCustomers]);

  useEffect(() => {
    if (!personOpen) return;
    api<any[]>('/users').then(setHubUsers).catch(reason => setPersonError(errorText(reason)));
  }, [personOpen]);

  const saveProfile = async () => {
    if (!canManageCustomers) {
      setProfileEdit(null);
      return;
    }
    if (!profileEdit?.name?.trim()) return;
    setBusy(true);
    setProfileError('');
    try {
      await api('/customers', 'POST', { ...profileEdit, id: customer.id });
      setProfileEdit(null);
      toast.push('success', 'Company profile saved');
      await load();
    } catch (reason) { setProfileError(errorText(reason)); } finally { setBusy(false); }
  };

  const refresh = async () => {
    if (!canManageCustomers) {
      toast.push('error', CUSTOMER_READ_ONLY_MESSAGE);
      return;
    }
    setBusy(true);
    try {
      const result = await api<any>(`/customers/${customer.id}/refresh`, 'POST', {});
      toast.push('success', result.found ? 'Logo and company info refreshed' : 'Refresh finished; no newer public logo found');
      await load();
    } catch (reason) { toast.push('error', errorText(reason)); } finally { setBusy(false); }
  };

  const openLogo = () => {
    if (!canManageCustomers) return;
    setLogoData('');
    setLogoUrl('');
    setLogoPreview(customer.logo_data || customer.logo_url || '');
    setLogoReset(false);
    setLogoError('');
    setLogoOpen(true);
  };

  const saveLogo = async () => {
    if (!canManageCustomers) {
      setLogoOpen(false);
      return;
    }
    const payload = logoData ? { logo_data: logoData } : logoUrl.trim() ? { logo_url: logoUrl.trim() } : logoReset ? { clear: true } : null;
    if (!payload) {
      setLogoError('Choose an image, enter an Image URL, or reset to initials.');
      return;
    }
    setBusy(true);
    setLogoError('');
    try {
      await api(`/customers/${customer.id}/logo`, 'POST', payload);
      setLogoOpen(false);
      toast.push('success', logoReset ? 'Logo reset to initials' : 'Logo saved for offline use');
      await load();
    } catch (reason) { setLogoError(errorText(reason)); } finally { setBusy(false); }
  };

  const savePerson = async () => {
    if (!canManageCustomers) {
      setPersonEdit(null);
      return;
    }
    if (!personEdit?.name?.trim()) {
      setPersonError('Full Name is required.');
      return;
    }
    setBusy(true);
    setPersonError('');
    try {
      await api(`/customers/${customer.id}/contacts`, 'POST', { ...personEdit, is_primary: Boolean(personEdit.is_primary), grant_hub_access: Boolean(personEdit.grant_hub_access) });
      setPersonEdit(null);
      toast.push('success', personEdit.id ? 'Person saved' : 'Person added');
      await load();
    } catch (reason) { setPersonError(errorText(reason)); } finally { setBusy(false); }
  };

  const setPrimary = async (contact: any) => {
    if (!canManageCustomers) return;
    try {
      await api(`/customers/${customer.id}/contacts`, 'POST', { ...contact, is_primary: true });
      toast.push('success', `${contact.name} is now the primary contact`);
      await load();
    } catch (reason) { toast.push('error', errorText(reason)); }
  };

  const grantAccess = async () => {
    if (!isAdmin) return;
    if (!grantForm.username.trim() || grantForm.password.length < 4) {
      setGrantError('Username and a temporary password of at least 4 characters are required.');
      return;
    }
    setBusy(true);
    setGrantError('');
    try {
      await api(`/customers/${customer.id}/contacts/${grantContact.id}/grant-access`, 'POST', grantForm);
      setGrantContact(null);
      toast.push('success', 'Hub access created and linked');
      await load();
    } catch (reason) { setGrantError(errorText(reason)); } finally { setBusy(false); }
  };

  if (!customer) return <div className="w-full min-w-0">{error ? <ErrorState message={error} /> : <LoadingState label="Loading customer card…" />}</div>;

  const contacts = customer.contacts || [];
  const linkCounts = customer.link_counts || { contracts: 0, programs: 0, entities: 0, time_reports: 0 };
  const logoSource = customer.logo_data || customer.logo_url || '';
  const linkedButtons = (kind: LinkedWorkKind) => canManageCustomers ? <div className="flex shrink-0 flex-wrap justify-end gap-1.5"><button type="button" onClick={() => setLinkedWork({ kind, mode: 'create' })} className="btn-glass-primary px-2.5 py-1 text-[10px] font-bold">+ Add</button><button type="button" onClick={() => setLinkedWork({ kind, mode: 'link' })} className="btn-glass px-2.5 py-1 text-[10px] font-bold"><Link2 size={11} className="mr-1 inline" />Link</button></div> : null;

  return (
    <div className="w-full min-w-0 space-y-4">
      {error && <ErrorState message={error} />}
      {me && !canManageCustomers && <div className="glass-panel rounded-xl px-3 py-2 text-[11px] leading-5 text-slate-600">{CUSTOMER_READ_ONLY_MESSAGE}</div>}
      <Card className="p-4 sm:p-5">
        <div className="flex min-w-0 items-start gap-3 sm:gap-4">
          <LogoTile src={logoSource} name={customer.name} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="min-w-0 break-words text-lg font-extrabold text-navy sm:text-xl">{customer.name}</h1>
              <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold', customer.status === 'active' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600')}>{formatStatus(customer.status)}</span>
            </div>
            <p className="mt-1 break-words text-[11px] text-slate-500">{[customer.country, customer.industry].filter(Boolean).join(' · ') || 'Company profile'}</p>
            {customer.website && <a href={customer.website} target="_blank" rel="noreferrer" className="mt-1 block break-all text-xs font-semibold text-blue-600 hover:underline">{customer.website}</a>}
            {customer.logo_source && <span className="mt-2 inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">Logo: {sourceLabels[customer.logo_source] || customer.logo_source}</span>}
          </div>
          {canManageCustomers && <ActionMenu label={`Actions for ${customer.name}`} actions={[
            { label: 'Edit Company Profile', icon: Pencil, onClick: () => { setProfileEdit({ ...customer }); setProfileError(''); } },
            { label: 'Refresh Logo & Info', icon: RefreshCw, disabled: busy, onClick: refresh },
            { label: 'Change / Upload Logo', icon: ImageIcon, onClick: openLogo },
            { label: customer.status === 'active' ? 'Archive Customer' : 'Restore Customer', icon: customer.status === 'active' ? Archive : RotateCcw, divider: true, onClick: () => setArchiveConfirm(true) },
          ]} />}
        </div>
        <div className="mt-4 flex gap-1 overflow-x-auto border-b border-slate-200" role="tablist" aria-label="Customer card sections">
          {([['contacts', `Contacts (${contacts.length})`], ['profile', 'Company Profile'], ['links', `Linked Work (${Object.values(linkCounts).reduce((sum: number, value) => sum + Number(value), 0)})`], ['notes', 'Notes']] as const).map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={cn('shrink-0 rounded-t-lg px-3 py-2 text-xs font-bold', tab === id ? 'bg-blue-500/10 text-blue-700' : 'text-slate-500')}>{label}</button>)}
        </div>
      </Card>

      {tab === 'contacts' && <Card className="p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <div><h2 className="flex items-center gap-2 text-sm font-bold text-navy"><Users size={16} /> Contacts / People</h2><p className="text-[11px] text-slate-500">External contacts do not need Hub accounts.</p></div>
          <span className="flex-1" />{canManageCustomers && <button type="button" onClick={() => openPerson()} className={buttonCls}><Plus size={13} className="mr-1 inline" /> Add Person</button>}
        </div>
        {contacts.length === 0 ? <div className="rounded-2xl border border-dashed border-slate-300 p-5 text-center sm:p-8"><Users className="mx-auto mb-2 text-slate-400" size={28} /><p className="mx-auto max-w-md text-sm text-slate-600">{canManageCustomers ? 'Customer created — add contacts or people linked to this account (no Hub login required).' : 'No contacts or people are linked to this account.'}</p>{canManageCustomers && <button type="button" onClick={() => openPerson()} className={buttonCls + ' mt-4'}><Plus size={13} className="mr-1 inline" /> Add Person</button>}</div> : <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">{contacts.map((contact: any) => <article key={contact.id} className="min-w-0 rounded-2xl border border-slate-200/80 bg-card p-4">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-navy text-sm font-extrabold text-white">{initials(contact.name)}</span>
            <div className="min-w-0 flex-1"><h3 className="break-words text-sm font-bold text-navy">{contact.name}</h3><p className="break-words text-[11px] text-slate-500">{[contact.role_title, contact.department].filter(Boolean).join(' · ') || '—'}</p></div>
            {canManageCustomers && <RowActionMenu label={`Actions for ${contact.name}`} actions={[
              { label: 'Edit', icon: Pencil, onClick: () => openPerson(contact) },
              ...(!contact.is_primary ? [{ label: 'Set as Primary', icon: Star, onClick: () => setPrimary(contact) }] : []),
              ...(isAdmin ? [contact.is_hub_user ? { label: 'Unlink Hub User', icon: Unlink, onClick: () => setUnlinkContact(contact) } : { label: 'Grant Hub Access', icon: UserPlus, onClick: () => { setGrantContact(contact); setGrantForm({ username: '', user_type: 'client_stakeholder', password: '' }); setGrantError(''); } }] : []),
              { label: 'Remove', icon: Trash2, destructive: true, divider: true, onClick: () => setRemoveContact(contact) },
            ]} />}
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {contact.is_primary && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">Primary</span>}
            {contact.is_hub_user ? <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-700">Hub User · {contact.hub_user_type}{!contact.hub_user_active ? ` · ${formatStatus('inactive')}` : ''}</span> : <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">External Contact</span>}
          </div>
          <div className="mt-3 space-y-1 text-xs">
            {contact.email && <a href={`mailto:${contact.email}`} className="flex items-center gap-2 break-all text-blue-600 hover:underline"><Mail size={13} className="shrink-0" />{contact.email}</a>}
            {contact.phone && <a href={`tel:${contact.phone}`} className="flex items-center gap-2 break-all text-blue-600 hover:underline"><Phone size={13} className="shrink-0" />{contact.phone}</a>}
          </div>
          {contact.notes && <p className="mt-3 whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-2 text-[11px] text-slate-600">{contact.notes}</p>}
        </article>)}</div>}
      </Card>}

      {tab === 'profile' && <Card className="p-4 sm:p-5">
        <div className="mb-4 flex items-center gap-2"><Building2 size={16} /><h2 className="text-sm font-bold text-navy">Company Profile</h2><span className="flex-1" />{canManageCustomers && <button type="button" className={secondaryCls} onClick={() => setProfileEdit({ ...customer })}>Edit Profile</button>}</div>
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">{[['Legal name', customer.legal_name], ['Country', customer.country], ['Country code', customer.country_code], ['City', customer.city], ['Organization number', customer.org_number], ['LEI', customer.lei], ['Industry', customer.industry], ['Website', customer.website], ['Primary contact (legacy)', customer.primary_contact_name]].map(([label, value]) => <div key={String(label)} className="min-w-0 rounded-xl bg-slate-50 p-3"><dt className="text-[10px] font-bold uppercase tracking-wide text-slate-400">{label}</dt><dd className="mt-1 break-words text-xs font-semibold text-navy">{String(value || '—')}</dd></div>)}</dl>
        {customer.summary && <div className="mt-4 rounded-xl bg-slate-50 p-3"><h3 className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Summary</h3><p className="mt-1 whitespace-pre-wrap break-words text-xs leading-5 text-slate-600">{customer.summary}</p></div>}
      </Card>}

      {tab === 'notes' && <Card className="p-4 sm:p-5"><div className="mb-3 flex items-center gap-2"><FileText size={16} /><h2 className="text-sm font-bold text-navy">Notes</h2><span className="flex-1" />{canManageCustomers && <button type="button" className={secondaryCls} onClick={() => setProfileEdit({ ...customer })}>Edit Notes</button>}</div>{customer.notes ? <p className="whitespace-pre-wrap break-words text-xs leading-6 text-slate-600">{customer.notes}</p> : <EmptyState>No notes yet. Use Edit Notes to add context for this customer.</EmptyState>}</Card>}

      {tab === 'links' && <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="min-w-0 p-4"><div className="mb-3 flex flex-wrap items-center gap-2"><h2 className="flex items-center gap-2 text-sm font-bold text-navy"><Link2 size={15} /> Contracts ({linkCounts.contracts})</h2><span className="flex-1" />{linkedButtons('contract')}</div>{(customer.contracts || []).length ? <div className="space-y-2">{customer.contracts.map((row: any) => <div key={row.id} className="rounded-xl bg-slate-50 p-3 text-xs"><div className="font-bold text-navy">{row.name}</div><div className="mt-1 text-slate-500">{formatStatus(row.status)}{row.supplier_contract_id ? ` · Supplier ref ${row.supplier_contract_id}` : ''}{row.total_budget ? ` · ${Number(row.total_budget).toLocaleString()} ${row.currency || ''}` : ''}</div></div>)}</div> : <EmptyState>No linked contracts. Add a new contract or link an unlinked one.</EmptyState>}</Card>
        <Card className="min-w-0 p-4"><div className="mb-3 flex flex-wrap items-center gap-2"><h2 className="flex items-center gap-2 text-sm font-bold text-navy"><Link2 size={15} /> Programs ({linkCounts.programs})</h2><span className="flex-1" />{linkedButtons('program')}</div>{(customer.programs || []).length ? <div className="space-y-2">{customer.programs.map((row: any) => <div key={row.id} className="rounded-xl bg-slate-50 p-3 text-xs"><div className="font-bold text-navy">{row.name}</div><div className="mt-1 text-slate-500">{[row.code, formatStatus(row.status)].filter(Boolean).join(' · ')}</div></div>)}</div> : <EmptyState>No linked programs. Add a new program or link an unlinked one.</EmptyState>}</Card>
        <Card className="min-w-0 p-4"><div className="mb-3 flex flex-wrap items-center gap-2"><h2 className="flex items-center gap-2 text-sm font-bold text-navy"><Building2 size={15} /> Entities ({linkCounts.entities})</h2><span className="flex-1" />{linkedButtons('entity')}</div>{(customer.entities || []).length ? <div className="space-y-2">{customer.entities.map((row: any) => <div key={row.id} className="rounded-xl bg-slate-50 p-3 text-xs"><div className="font-bold text-navy">{row.name}</div><div className="mt-1 text-slate-500">{[row.code, formatStatus(row.status)].filter(Boolean).join(' · ')}</div></div>)}</div> : <EmptyState>No linked entities. Add a new entity or link an unlinked one.</EmptyState>}</Card>
        <Card className="min-w-0 p-4"><div className="mb-3 flex flex-wrap items-center gap-2"><h2 className="flex items-center gap-2 text-sm font-bold text-navy"><Clock3 size={15} /> Time Reporting ({linkCounts.time_reports})</h2><span className="flex-1" />{linkedButtons('time_report')}</div>{(customer.time_reports || []).length ? <div className="space-y-2">{customer.time_reports.map((row: any) => <div key={row.id} className="rounded-xl bg-slate-50 p-3 text-xs"><div className="font-bold text-navy">{row.period || row.period_start} · {row.owner}</div><div className="mt-1 break-words text-slate-500">{formatStatus(row.status)} · {row.id}</div></div>)}</div> : <EmptyState>No linked time reports. Add a period or link an unlinked draft.</EmptyState>}</Card>
      </div>}

      {linkedWork && canManageCustomers && <LinkedWorkModal customer={customer} kind={linkedWork.kind} initialMode={linkedWork.mode} onClose={() => setLinkedWork(null)} onSaved={load} />}

      {profileEdit && canManageCustomers && <Modal wide title="Edit Company Profile" onClose={() => setProfileEdit(null)} footer={<><button type="button" className={secondaryCls} onClick={() => setProfileEdit(null)}>Cancel</button><button type="button" className={buttonCls} disabled={busy || !profileEdit.name?.trim()} onClick={saveProfile}>Save Profile</button></>}>
        {profileError && <div className="mb-3"><ErrorState message={profileError} /></div>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><TextField label="Customer Name *" required value={profileEdit.name || ''} onChange={value => setProfileEdit({ ...profileEdit, name: value })} /><TextField label="Legal name" value={profileEdit.legal_name || ''} onChange={value => setProfileEdit({ ...profileEdit, legal_name: value })} /><TextField label="Code" value={profileEdit.code || ''} onChange={value => setProfileEdit({ ...profileEdit, code: value })} /><TextField label="Country" value={profileEdit.country || ''} onChange={value => setProfileEdit({ ...profileEdit, country: value })} /><TextField label="Country code" value={profileEdit.country_code || ''} onChange={value => setProfileEdit({ ...profileEdit, country_code: value })} /><TextField label="City" value={profileEdit.city || ''} onChange={value => setProfileEdit({ ...profileEdit, city: value })} /><TextField label="Website" type="url" value={profileEdit.website || ''} onChange={value => setProfileEdit({ ...profileEdit, website: value })} /><FormField label="Industry"><IndustrySelect value={profileEdit.industry || ''} onChange={value => setProfileEdit({ ...profileEdit, industry: value })} /></FormField><TextField label="Organization number" value={profileEdit.org_number || ''} onChange={value => setProfileEdit({ ...profileEdit, org_number: value })} /><TextField label="LEI" value={profileEdit.lei || ''} onChange={value => setProfileEdit({ ...profileEdit, lei: value })} /></div>
        <FormField label="Summary"><textarea rows={3} value={profileEdit.summary || ''} onChange={event => setProfileEdit({ ...profileEdit, summary: event.target.value })} className={inputCls} /></FormField>
        <FormField label="Notes"><textarea rows={3} value={profileEdit.notes || ''} onChange={event => setProfileEdit({ ...profileEdit, notes: event.target.value })} className={inputCls} /></FormField>
      </Modal>}

      {logoOpen && canManageCustomers && <Modal title="Change / Upload Logo" subtitle="Cached safely on The Hub for offline and Android WebView use." onClose={() => setLogoOpen(false)} footer={<><button type="button" className={secondaryCls} onClick={() => { setLogoData(''); setLogoUrl(''); setLogoPreview(''); setLogoReset(true); setLogoError(''); }}>Reset to Initials</button><button type="button" className={secondaryCls} onClick={() => setLogoOpen(false)}>Cancel</button><button type="button" className={buttonCls} disabled={busy} onClick={saveLogo}>Save Logo</button></>}>
        <div className="mb-4 flex justify-center rounded-2xl bg-slate-50 p-4"><LogoTile src={logoPreview} name={customer.name} /></div>
        {logoError && <div className="mb-3"><ErrorState message={logoError} /></div>}
        <FormField label="Image file (.png, .jpg, .webp, .svg, .ico · max 200 KB)"><input type="file" accept=".png,.jpg,.jpeg,.webp,.svg,.ico,image/png,image/jpeg,image/webp,image/svg+xml,image/x-icon" onChange={event => {
          const file = event.target.files?.[0];
          if (!file) return;
          if (file.size > 200 * 1024) { setLogoError('Image exceeds 200 KB.'); event.target.value = ''; return; }
          setLogoError('');
          const reader = new FileReader();
          reader.onload = () => { const result = String(reader.result || ''); setLogoData(result); setLogoPreview(result); setLogoReset(false); };
          reader.onerror = () => setLogoError('Could not read that image.');
          reader.readAsDataURL(file);
        }} className={smallInputCls} /></FormField>
        <div className="my-3 text-center text-[10px] font-bold uppercase text-slate-400">or</div>
        <FormField label="Image URL (fetched safely server-side)"><input type="url" value={logoUrl} onChange={event => { setLogoUrl(event.target.value); setLogoData(''); setLogoReset(false); }} placeholder="https://example.com/logo.png" className={smallInputCls} /></FormField>
        <p className="mt-2 flex items-start gap-2 text-[11px] leading-4 text-slate-500"><Upload size={13} className="mt-0.5 shrink-0" /> SVG scripts, event handlers, private-network URLs, and files over 200 KB are rejected.</p>
      </Modal>}

      {personEdit && canManageCustomers && <Modal wide title={personEdit.id ? 'Edit Person' : '+ Add Person'} subtitle="External contacts are not Hub users; free-text name, email, and phone are intentional." onClose={() => setPersonEdit(null)} footer={<><button type="button" className={secondaryCls} onClick={() => setPersonEdit(null)}>Cancel</button><button type="button" className={buttonCls} disabled={busy || !personEdit.name?.trim()} onClick={savePerson}>{personEdit.id ? 'Save Person' : 'Add Person'}</button></>}>
        {personError && <div className="mb-3"><ErrorState message={personError} /></div>}
        <div className="mb-4 rounded-xl bg-blue-50 p-3">
          {personEdit.is_hub_user ? <FormField label="Linked Hub user"><input disabled value={`${personEdit.name} (${personEdit.user_username})`} className={smallInputCls} /></FormField> : <FormField label="Link existing Hub user (optional)"><UserSelect ariaLabel="Link existing Hub user" allowCreate={false} value={personEdit.user_username || ''} onChange={username => {
            const selected = hubUsers.find(user => user.username === username);
            setPersonEdit((current: any) => ({ ...current, user_username: username, grant_hub_access: false, name: selected?.name || current.name, email: selected?.email || current.email, phone: selected?.phone || current.phone }));
          }} /></FormField>}
          <p className="text-[11px] leading-4 text-slate-500">Leave the picker blank to keep this person as an External Contact. Picking an existing user auto-fills their details.</p>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><TextField label="Full Name *" required value={personEdit.name || ''} onChange={value => setPersonEdit({ ...personEdit, name: value })} /><TextField label="Role / Title" value={personEdit.role_title || ''} onChange={value => setPersonEdit({ ...personEdit, role_title: value })} /><TextField label="Department" value={personEdit.department || ''} onChange={value => setPersonEdit({ ...personEdit, department: value })} /><TextField label="Email" type="email" value={personEdit.email || ''} onChange={value => setPersonEdit({ ...personEdit, email: value })} /><TextField label="Phone" type="tel" value={personEdit.phone || ''} onChange={value => setPersonEdit({ ...personEdit, phone: value })} /></div>
        <label className="mb-3 flex items-center gap-2 text-xs font-semibold text-slate-600"><input type="checkbox" checked={Boolean(personEdit.is_primary)} onChange={event => setPersonEdit({ ...personEdit, is_primary: event.target.checked })} />Set as primary contact</label>
        <FormField label="Notes"><textarea rows={3} value={personEdit.notes || ''} onChange={event => setPersonEdit({ ...personEdit, notes: event.target.value })} className={inputCls} /></FormField>
        {isAdmin && !personEdit.is_hub_user && !personEdit.user_username && <div className="mt-3 rounded-xl border border-slate-200 p-3">
          <label className="flex items-start gap-2 text-xs font-semibold text-slate-600"><input type="checkbox" className="mt-0.5" checked={Boolean(personEdit.grant_hub_access)} onChange={event => setPersonEdit({ ...personEdit, grant_hub_access: event.target.checked })} /><span>Also give access to The Hub (create login)<span className="mt-1 block font-normal text-slate-500">Admin only and OFF by default. External contacts do NOT need this switch.</span></span></label>
          {personEdit.grant_hub_access && <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2"><TextField label="Username *" required value={personEdit.username || ''} onChange={value => setPersonEdit({ ...personEdit, username: value })} /><FormField label="User Type"><select value={personEdit.user_type || 'client_stakeholder'} onChange={event => setPersonEdit({ ...personEdit, user_type: event.target.value })} className={smallInputCls}><option value="client_stakeholder">client_stakeholder</option><option value="viewer">viewer</option></select></FormField><TextField label="Temporary Password *" type="password" required value={personEdit.password || ''} onChange={value => setPersonEdit({ ...personEdit, password: value })} /></div>}
        </div>}
      </Modal>}

      {grantContact && isAdmin && canManageCustomers && <Modal title={`Grant Hub Access · ${grantContact.name}`} subtitle="Creates a separate Hub login and links it to this external contact." onClose={() => setGrantContact(null)} footer={<><button type="button" className={secondaryCls} onClick={() => setGrantContact(null)}>Cancel</button><button type="button" className={buttonCls} disabled={busy} onClick={grantAccess}>Grant Hub Access</button></>}>
        {grantError && <div className="mb-3"><ErrorState message={grantError} /></div>}
        <TextField label="Username *" required value={grantForm.username} onChange={value => setGrantForm({ ...grantForm, username: value })} />
        <FormField label="User Type"><select value={grantForm.user_type} onChange={event => setGrantForm({ ...grantForm, user_type: event.target.value })} className={smallInputCls}><option value="client_stakeholder">client_stakeholder</option><option value="viewer">viewer</option></select></FormField>
        <TextField label="Temporary Password *" type="password" required value={grantForm.password} onChange={value => setGrantForm({ ...grantForm, password: value })} />
      </Modal>}

      {removeContact && canManageCustomers && <ConfirmDialog title="Remove person?" destructive confirmLabel="Remove" message={`Remove ${removeContact.name} from ${customer.name}? The Hub user account, if linked, will not be deleted.`} onCancel={() => setRemoveContact(null)} onConfirm={async () => { try { await api(`/customers/${customer.id}/contacts/${removeContact.id}/delete`, 'POST', {}); setRemoveContact(null); toast.push('success', 'Person removed'); await load(); } catch (reason) { toast.push('error', errorText(reason)); setRemoveContact(null); } }} />}
      {unlinkContact && isAdmin && canManageCustomers && <ConfirmDialog title="Unlink Hub user?" confirmLabel="Unlink" message={`Unlink ${unlinkContact.user_username} from ${unlinkContact.name}? The Hub user account and this contact will both be kept.`} onCancel={() => setUnlinkContact(null)} onConfirm={async () => { try { await api(`/customers/${customer.id}/contacts/${unlinkContact.id}/unlink-user`, 'POST', {}); setUnlinkContact(null); toast.push('success', 'Hub user unlinked'); await load(); } catch (reason) { toast.push('error', errorText(reason)); setUnlinkContact(null); } }} />}
      {archiveConfirm && canManageCustomers && <ConfirmDialog title={customer.status === 'active' ? 'Archive customer?' : 'Restore customer?'} confirmLabel={customer.status === 'active' ? 'Archive' : 'Restore'} destructive={customer.status === 'active'} message={`${customer.status === 'active' ? 'Archive' : 'Restore'} ${customer.name}? Existing Contracts, Programs, Entities, and Time Reporting links are preserved.`} onCancel={() => setArchiveConfirm(false)} onConfirm={async () => { try { await api(`/customers/${customer.id}/status`, 'POST', { status: customer.status === 'active' ? 'archived' : 'active' }); setArchiveConfirm(false); toast.push('success', 'Customer status updated'); await load(); } catch (reason) { toast.push('error', errorText(reason)); setArchiveConfirm(false); } }} />}
    </div>
  );
}
