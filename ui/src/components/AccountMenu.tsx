import { useEffect, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { Bot, CalendarDays, ChevronRight, CreditCard, KeyRound, Layers, Lock, LogOut, Palette, Users } from 'lucide-react';
import { useHub } from '../store/HubContext';
import { api, ApiError, setToken } from '../lib/api';
import type { ViewType, WorkspacePlan } from '../types';
import { cn } from '../utils';
import { ErrorState, LoadingState, inputCls } from './ui';
import { FormField, Modal, useToast } from './Dialog';

const PERMISSION_SNAPSHOT = [
  { key: 'can_manage_customers', label: 'Customers' },
  { key: 'can_manage_contracts', label: 'Contracts' },
  { key: 'can_time_report', label: 'Time' },
  { key: 'can_approve_time', label: 'Approve' },
  { key: 'can_expenses', label: 'Expenses' },
  { key: 'can_edit_work', label: 'Edit Work' },
] as const;

const STATUS_LABELS: Record<WorkspacePlan['status'], string> = {
  trial: 'Trial',
  active: 'Active',
  past_due: 'Past Due',
  enterprise: 'Enterprise',
};

const ACTION_CLASS = 'flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-blue-500/10 hover:text-blue-700';

type PlanForm = {
  name: string;
  status: WorkspacePlan['status'];
  billing_cycle: string;
  seat_limit: string;
  renewal_date: string;
  notes: string;
};

const formFromPlan = (plan?: WorkspacePlan | null): PlanForm => ({
  name: plan?.name || '',
  status: plan?.status || 'active',
  billing_cycle: plan?.billing_cycle || 'Annual',
  seat_limit: String(plan?.seat_limit ?? 25),
  renewal_date: plan?.renewal_date || '',
  notes: plan?.notes || '',
});

const errorText = (reason: unknown) => reason instanceof ApiError ? String(reason.data?.error || reason.message) : String(reason);

const statusClass = (status: WorkspacePlan['status']) => {
  if (status === 'active') return 'border-emerald-200 bg-emerald-50 text-emerald-700';
  if (status === 'past_due') return 'border-rose-200 bg-rose-50 text-rose-700';
  if (status === 'enterprise') return 'border-amber-200 bg-amber-50 text-amber-700';
  return 'border-blue-200 bg-blue-50 text-blue-700';
};

export default function AccountMenu({ collapsed, onNavigate }: { collapsed: boolean; onNavigate: (view: ViewType) => void }) {
  const { state } = useHub();
  const toast = useToast();
  const me = state.me;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{ top: number; left: number; width: number } | null>(null);
  const [modal, setModal] = useState<'plan' | 'security' | null>(null);
  const [livePlan, setLivePlan] = useState<WorkspacePlan | null>(null);
  const [planForm, setPlanForm] = useState<PlanForm>(() => formFromPlan(null));
  const [planLoading, setPlanLoading] = useState(false);
  const [planBusy, setPlanBusy] = useState(false);
  const [planError, setPlanError] = useState('');
  const [security, setSecurity] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [securityBusy, setSecurityBusy] = useState(false);
  const [securityError, setSecurityError] = useState('');
  const [loggingOut, setLoggingOut] = useState(false);

  const isAdmin = Boolean(me?.role === 'admin' || me?.user_type === 'admin');
  const plan = livePlan || me?.plan || null;
  const initials = (me?.name || me?.username || '?').split(/\s+/).map(word => word[0]).join('').slice(0, 2).toUpperCase();
  const allPermissions = PERMISSION_SNAPSHOT.every(permission => Boolean(me?.permissions?.[permission.key]));
  const seatPercent = plan ? Math.min(100, Math.round(plan.seats_used / Math.max(1, plan.seat_limit) * 100)) : 0;
  const overSeats = Boolean(plan && plan.seats_used > plan.seat_limit);

  useEffect(() => {
    if (me?.plan) setLivePlan(me.plan);
  }, [me?.plan]);

  useEffect(() => {
    if (!open) return;
    const updatePosition = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const width = Math.min(360, window.innerWidth - 16);
      const height = Math.min(menuRef.current?.offsetHeight || 620, window.innerHeight - 16);
      let left = window.innerWidth < 768 ? 8 : rect.right + 12;
      if (window.innerWidth >= 768 && left + width > window.innerWidth - 8) left = rect.left - width - 12;
      left = Math.max(8, Math.min(left, window.innerWidth - width - 8));
      const top = Math.max(8, Math.min(rect.bottom - height, window.innerHeight - height - 8));
      setPosition({ top, left, width });
    };
    const pointer = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (!menuRef.current?.contains(target) && !triggerRef.current?.contains(target)) {
        setOpen(false);
        setPosition(null);
      }
    };
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setOpen(false);
      setPosition(null);
      triggerRef.current?.focus();
    };
    updatePosition();
    menuRef.current?.focus();
    document.addEventListener('mousedown', pointer);
    document.addEventListener('keydown', key);
    window.addEventListener('resize', updatePosition);
    return () => {
      document.removeEventListener('mousedown', pointer);
      document.removeEventListener('keydown', key);
      window.removeEventListener('resize', updatePosition);
    };
  }, [open]);

  const close = () => {
    setOpen(false);
    setPosition(null);
  };

  const openPlan = () => {
    const current = me?.plan || null;
    close();
    triggerRef.current?.focus();
    setLivePlan(current);
    setPlanForm(formFromPlan(current));
    setPlanError('');
    setPlanLoading(true);
    setModal('plan');
    api<WorkspacePlan>('/workspace-plan').then(fresh => {
      setLivePlan(fresh);
      setPlanForm(formFromPlan(fresh));
    }).catch(reason => setPlanError(errorText(reason))).finally(() => setPlanLoading(false));
  };

  const openSecurity = () => {
    close();
    triggerRef.current?.focus();
    setSecurity({ currentPassword: '', newPassword: '', confirmPassword: '' });
    setSecurityError('');
    setModal('security');
  };

  const navigateSettings = (tab: 'display' | 'users') => {
    close();
    onNavigate('settings');
    window.setTimeout(() => window.dispatchEvent(new CustomEvent('hub:open-settings', { detail: tab })), 0);
  };

  const savePlan = async () => {
    const seatLimit = Number(planForm.seat_limit);
    if (!planForm.name.trim() || !planForm.billing_cycle.trim() || !Number.isInteger(seatLimit) || seatLimit < 1) {
      setPlanError('Enter a plan name, billing cycle, and a whole-number seat limit of at least 1.');
      return;
    }
    setPlanBusy(true);
    setPlanError('');
    try {
      const result = await api<{ ok: boolean; plan: WorkspacePlan }>('/workspace-plan', 'POST', { ...planForm, seat_limit: seatLimit });
      setLivePlan(result.plan);
      setPlanForm(formFromPlan(result.plan));
      window.dispatchEvent(new Event('hub:me-changed'));
      toast.push('success', 'Workspace plan saved');
      setModal(null);
    } catch (reason) {
      setPlanError(errorText(reason));
    } finally {
      setPlanBusy(false);
    }
  };

  const changePassword = async (event: FormEvent) => {
    event.preventDefault();
    if (security.newPassword.length < 6) {
      setSecurityError('New password must contain at least 6 characters.');
      return;
    }
    if (security.newPassword !== security.confirmPassword) {
      setSecurityError('New password and confirmation do not match.');
      return;
    }
    setSecurityBusy(true);
    setSecurityError('');
    try {
      await api('/me/password', 'POST', { current_password: security.currentPassword, new_password: security.newPassword });
      setSecurity({ currentPassword: '', newPassword: '', confirmPassword: '' });
      toast.push('success', 'Password updated');
      setModal(null);
    } catch (reason) {
      setSecurityError(errorText(reason));
    } finally {
      setSecurityBusy(false);
    }
  };

  const logOff = async () => {
    close();
    setLoggingOut(true);
    try {
      await api('/logout', 'POST', {});
    } catch {}
    finally {
      setToken('');
      window.dispatchEvent(new Event('hub:logout'));
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label="Account menu"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={!me || loggingOut}
        onClick={() => { if (open) close(); else { setPosition(null); setOpen(true); } }}
        className={cn('flex h-10 min-w-0 items-center gap-2 rounded-2xl p-1 text-left hover:bg-blue-500/10 disabled:opacity-50', collapsed ? 'mx-auto w-10 justify-center' : 'w-full')}
        title={me ? `${me.name} (@${me.username})` : 'Loading account'}
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-navy text-[11px] font-bold text-white">{initials}</span>
        {!collapsed && me && <span className="min-w-0 flex-1"><span className="block truncate text-[12px] font-bold text-slate-800">{me.name}</span><span className="block truncate text-[10px] text-slate-500">{me.user_type_label || me.role}</span></span>}
      </button>
      {open && me && createPortal(
        <div
          ref={menuRef}
          role="menu"
          aria-label="Account options"
          tabIndex={-1}
          className="menu-surface fixed z-[120] max-h-[calc(100dvh-1rem)] overflow-y-auto overscroll-contain rounded-[22px] border p-3 shadow-2xl outline-none"
          style={position ? { top: position.top, left: position.left, width: position.width } : { top: 8, left: 8, width: 'calc(100vw - 16px)', visibility: 'hidden' }}
        >
          <div className="flex items-center gap-3 border-b border-slate-200/80 px-1 pb-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-navy text-sm font-bold text-white">{initials}</span>
            <div className="min-w-0 flex-1"><div className="truncate text-sm font-bold text-navy">{me.name}</div><div className="truncate text-[11px] text-slate-500">@{me.username}</div></div>
            <span className={cn('shrink-0 rounded-full border px-2 py-1 text-[10px] font-bold', isAdmin ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-200 bg-slate-500/10 text-slate-600')}>{me.user_type_label || me.role}</span>
          </div>
          <section className="border-b border-slate-200/80 px-1 py-3">
            <div className="mb-2 text-[10px] font-bold uppercase tracking-widest text-slate-400">Permissions</div>
            <div className="flex flex-wrap gap-1.5">
              {isAdmin || allPermissions ? <span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-[10px] font-bold text-blue-700">Full Admin Access</span> : PERMISSION_SNAPSHOT.filter(permission => me.permissions?.[permission.key]).map(permission => <span key={permission.key} className="rounded-full border border-slate-200 bg-slate-500/10 px-2.5 py-1 text-[10px] font-semibold text-slate-600">{permission.label}</span>)}
              {!isAdmin && !allPermissions && !PERMISSION_SNAPSHOT.some(permission => me.permissions?.[permission.key]) && <span className="rounded-full border border-slate-200 px-2.5 py-1 text-[10px] font-semibold text-slate-500">Read-only access</span>}
            </div>
          </section>
          <section className="glass-recess my-3 rounded-2xl border p-3">
            <div className="flex items-start gap-2"><CreditCard size={16} className="mt-0.5 shrink-0 text-blue-600" aria-hidden="true" /><div className="min-w-0 flex-1"><div className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Workspace plan</div><div className="mt-0.5 break-words text-sm font-bold text-navy">{plan?.name || 'Loading plan…'}</div></div>{plan && <span className={cn('shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold', statusClass(plan.status))}>{STATUS_LABELS[plan.status]}</span>}</div>
            {plan && <>
              <div className="mt-3 flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-600"><span>{plan.seats_used} / {plan.seat_limit} seats</span><span>{plan.billing_cycle}</span></div>
              <div role="progressbar" aria-label="Workspace seats used" aria-valuemin={0} aria-valuemax={Math.max(plan.seat_limit, plan.seats_used)} aria-valuenow={plan.seats_used} className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-500/15"><div className={cn('h-full rounded-full', overSeats ? 'bg-rose-500' : 'bg-blue-600')} style={{ width: `${seatPercent}%` }} /></div>
              {plan.renewal_date && <div className="mt-2 flex items-center gap-1.5 text-[10px] text-slate-500"><CalendarDays size={12} aria-hidden="true" />Renews {plan.renewal_date}</div>}
              {plan.notes && <p className="mt-2 line-clamp-2 text-[10px] leading-4 text-slate-500">{plan.notes}</p>}
            </>}
            <button type="button" role="menuitem" onClick={openPlan} className="mt-3 flex w-full items-center justify-between rounded-xl border border-slate-200 bg-slate-500/5 px-3 py-2 text-[11px] font-bold text-blue-700 hover:bg-blue-500/10">Plan &amp; usage <span aria-hidden="true">→</span></button>
          </section>
          <div className="space-y-1">
            <button type="button" role="menuitem" onClick={openSecurity} className={ACTION_CLASS}><Lock size={15} aria-hidden="true" /><span className="flex-1">Account &amp; Security</span><ChevronRight size={14} aria-hidden="true" /></button>
            <button type="button" role="menuitem" onClick={() => navigateSettings('display')} className={ACTION_CLASS}><Palette size={15} aria-hidden="true" /><span className="flex-1">Display &amp; Theme</span><ChevronRight size={14} aria-hidden="true" /></button>
            {isAdmin && <button type="button" role="menuitem" onClick={() => navigateSettings('users')} className={ACTION_CLASS}><Users size={15} aria-hidden="true" /><span className="flex-1">Users &amp; Roles</span><ChevronRight size={14} aria-hidden="true" /></button>}
          </div>
          <div className="my-2 border-t border-slate-200/80" />
          <button type="button" role="menuitem" disabled={loggingOut} onClick={logOff} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-rose-600 hover:bg-rose-500/10 disabled:opacity-50"><LogOut size={15} aria-hidden="true" />{loggingOut ? 'Signing off…' : 'Log off'}</button>
          <div className="mt-2 border-t border-slate-200/80 px-1 pt-2 text-center text-[10px] text-slate-400">The Hub{me.version ? ` · v${me.version.replace(/^v/, '')}` : ''}</div>
        </div>,
        document.body,
      )}
      {modal === 'plan' && <Modal title="Plan & usage" subtitle={plan?.name || 'Workspace subscription'} onClose={() => setModal(null)} wide footer={<><button type="button" onClick={() => setModal(null)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">{isAdmin ? 'Cancel' : 'Close'}</button>{isAdmin && <button type="button" disabled={planBusy || planLoading || !plan} onClick={savePlan} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40">{planBusy ? 'Saving…' : 'Save plan'}</button>}</>}>
        {planError && <div className="mb-3"><ErrorState message={planError} /></div>}
        {planLoading && !plan ? <LoadingState label="Loading live plan usage…" /> : plan && <>
          <div className="mb-4 grid grid-cols-3 gap-2">
            <div className="glass-recess rounded-xl border p-3 text-center"><Users size={16} className="mx-auto mb-1 text-blue-600" aria-hidden="true" /><div className="text-lg font-bold text-navy">{plan.seats_used}</div><div className="text-[10px] text-slate-500">Live users</div></div>
            <div className="glass-recess rounded-xl border p-3 text-center"><Layers size={16} className="mx-auto mb-1 text-blue-600" aria-hidden="true" /><div className="text-lg font-bold text-navy">{plan.modules_installed}</div><div className="text-[10px] text-slate-500">Modules installed</div></div>
            <div className="glass-recess rounded-xl border p-3 text-center"><Bot size={16} className="mx-auto mb-1 text-blue-600" aria-hidden="true" /><div className="text-lg font-bold text-navy">{plan.agents_installed}</div><div className="text-[10px] text-slate-500">Agents installed</div></div>
          </div>
          <div className="mb-4 rounded-xl border border-slate-200 bg-slate-500/5 px-3 py-2 text-xs text-slate-600"><span className="font-bold text-navy">{plan.seats_used} / {plan.seat_limit} seats</span><span className="mx-2">·</span>{plan.billing_cycle}{plan.renewal_date && <span> · Renews {plan.renewal_date}</span>}</div>
          {isAdmin ? <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Plan name"><input required value={planForm.name} onChange={event => setPlanForm({ ...planForm, name: event.target.value })} className={inputCls + ' py-1.5 text-xs'} /></FormField>
            <FormField label="Status"><select value={planForm.status} onChange={event => setPlanForm({ ...planForm, status: event.target.value as WorkspacePlan['status'] })} className={inputCls + ' py-1.5 text-xs'}>{Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></FormField>
            <FormField label="Billing cycle"><input required value={planForm.billing_cycle} onChange={event => setPlanForm({ ...planForm, billing_cycle: event.target.value })} className={inputCls + ' py-1.5 text-xs'} /></FormField>
            <FormField label="Seat limit"><input required type="number" min={1} step={1} value={planForm.seat_limit} onChange={event => setPlanForm({ ...planForm, seat_limit: event.target.value })} className={inputCls + ' py-1.5 text-xs'} /></FormField>
            <FormField label="Renewal date"><input type="date" value={planForm.renewal_date} onChange={event => setPlanForm({ ...planForm, renewal_date: event.target.value })} className={inputCls + ' py-1.5 text-xs'} /></FormField>
            <div className="sm:col-span-2"><FormField label="Notes"><textarea rows={3} value={planForm.notes} onChange={event => setPlanForm({ ...planForm, notes: event.target.value })} className={inputCls} /></FormField></div>
          </div> : <div className="space-y-2 text-xs text-slate-600"><div><span className="font-bold text-navy">Status:</span> {STATUS_LABELS[plan.status]}</div><div><span className="font-bold text-navy">Billing:</span> {plan.billing_cycle}</div>{plan.renewal_date && <div><span className="font-bold text-navy">Renewal:</span> {plan.renewal_date}</div>}{plan.notes && <p className="rounded-xl bg-slate-500/5 p-3 leading-5">{plan.notes}</p>}<p className="text-[11px] text-slate-500">Ask an Admin to change the workspace plan.</p></div>}
        </>}
      </Modal>}
      {modal === 'security' && me && <Modal title="Account & Security" subtitle="Profile details and password" onClose={() => setModal(null)} footer={<><button type="button" onClick={() => setModal(null)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">Cancel</button><button type="submit" form="account-password-form" disabled={securityBusy} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40">{securityBusy ? 'Updating…' : 'Update password'}</button></>}>
        <div className="mb-5 grid gap-2 rounded-2xl border border-slate-200 bg-slate-500/5 p-3 text-xs sm:grid-cols-2">
          <div><div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Full name</div><div className="mt-0.5 font-semibold text-navy">{me.name}</div></div>
          <div><div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Username</div><div className="mt-0.5 font-semibold text-navy">@{me.username}</div></div>
          <div><div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Email</div><div className="mt-0.5 break-words font-semibold text-navy">{me.email || '—'}</div></div>
          <div><div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Role</div><div className="mt-0.5 font-semibold text-navy">{me.user_type_label || me.role}</div></div>
        </div>
        <form id="account-password-form" onSubmit={changePassword}>
          <div className="mb-3 flex items-center gap-2"><KeyRound size={16} className="text-blue-600" aria-hidden="true" /><h3 className="text-sm font-bold text-navy">Change password</h3></div>
          {securityError && <div className="mb-3"><ErrorState message={securityError} /></div>}
          <FormField label="Current password"><input required type="password" autoComplete="current-password" value={security.currentPassword} onChange={event => setSecurity({ ...security, currentPassword: event.target.value })} className={inputCls + ' mb-3 py-2 text-xs'} /></FormField>
          <FormField label="New password"><input required minLength={6} type="password" autoComplete="new-password" value={security.newPassword} onChange={event => setSecurity({ ...security, newPassword: event.target.value })} className={inputCls + ' mb-3 py-2 text-xs'} /></FormField>
          <FormField label="Confirm new password"><input required minLength={6} type="password" autoComplete="new-password" value={security.confirmPassword} onChange={event => setSecurity({ ...security, confirmPassword: event.target.value })} className={inputCls + ' py-2 text-xs'} /></FormField>
        </form>
      </Modal>}
    </>
  );
}
