import { useEffect, useState } from 'react';
import { api, ApiError } from '../../lib/api';
import { Card, inputCls } from '../ui';
import { cn } from '../../utils';
import MailSettings from './MailSettings';
import { Modal, ConfirmDialog, FormField, useToast } from '../Dialog';
import { Building2, Map, Layers, FileText, Link2, Users, SlidersHorizontal, Palette, Coins, Mail } from 'lucide-react';
import { LineageRibbon, KanbanBoard, KanbanColumn, KanbanCard } from '../kanban/Kanban';
import RowActionMenu from '../RowActionMenu';
import { ArrowUp, ArrowDown, Pencil, FolderInput, Archive } from 'lucide-react';

function BillingDefaults() {
  const [v, setV] = useState<Record<string, string>>({ billing_default_currency: 'SEK', billing_pdf_max_mb: '5', allow_shared_projects: '0' });
  const [msg, setMsg] = useState('');
  useEffect(() => { api<any>('/settings').then(s => { const m = { ...v }; (s.program_settings || []).forEach((x: any) => { if (x.key.startsWith('billing_') || x.key === 'allow_shared_projects') m[x.key] = x.value; }); setV(m); }).catch(() => {}); }, []);
  const save = async () => { for (const k of ['billing_default_currency', 'billing_default_notice_text', 'billing_pdf_max_mb', 'allow_shared_projects', 'billing_default_worker_name', 'billing_default_time_reporter_name']) await api('/settings/set', 'POST', { key: k, value: v[k] || '' }); setMsg('Saved ✓'); };
  return (
    <Card className="mb-4 p-4">
      <div className="mb-3 text-sm font-bold text-navy">Billing Defaults (inherited by new contracts)</div>
      <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
        <label className="block"><span className="text-[11px] font-semibold text-slate-500">Default currency</span>
          <select value={v.billing_default_currency || 'SEK'} onChange={e => setV({ ...v, billing_default_currency: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'}><option>SEK</option><option>EUR</option><option>USD</option><option>NOK</option><option>DKK</option></select></label>
        <label className="block"><span className="text-[11px] font-semibold text-slate-500">PDF max upload (MB)</span>
          <input type="number" value={v.billing_pdf_max_mb || '5'} onChange={e => setV({ ...v, billing_pdf_max_mb: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'} /></label>
        <label className="block"><span className="text-[11px] font-semibold text-slate-500">Default worker name</span>
          <input value={v.billing_default_worker_name || ''} onChange={e => setV({ ...v, billing_default_worker_name: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'} /></label>
        <label className="block"><span className="text-[11px] font-semibold text-slate-500">Default time reporter</span>
          <input value={v.billing_default_time_reporter_name || ''} onChange={e => setV({ ...v, billing_default_time_reporter_name: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'} /></label>
        <label className="block md:col-span-2"><span className="text-[11px] font-semibold text-slate-500">Default self-billing notice text</span>
          <textarea rows={3} value={v.billing_default_notice_text || ''} onChange={e => setV({ ...v, billing_default_notice_text: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'} /></label>
        <label className="flex items-center gap-2 md:col-span-2"><input type="checkbox" checked={v.allow_shared_projects === '1'} onChange={e => setV({ ...v, allow_shared_projects: e.target.checked ? '1' : '0' })} />
          <span className="text-xs font-semibold text-slate-600">Allow a project to map to multiple programs</span></label>
      </div>
      <div className="mt-3 flex items-center gap-2"><button onClick={save} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white">Save</button>{msg && <span className="text-[11px] font-semibold text-emerald-600">{msg}</span>}</div>
    </Card>
  );
}

function ProgramsTab({ onManageMapping }: { onManageMapping: () => void }) {
  const toast = useToast();
  const [programs, setPrograms] = useState<any[]>([]);
  const [contracts, setContracts] = useState<any[]>([]);
  const [newProg, setNewProg] = useState(false);
  const [progForm, setProgForm] = useState<any>({ name: '', code: '', description: '', owner: '' });
  const [progErr, setProgErr] = useState('');
  const [saving, setSaving] = useState(false);
  const [archiveId, setArchiveId] = useState<any | null>(null);
  const [linkProg, setLinkProg] = useState<any | null>(null);
  const [linkVal, setLinkVal] = useState('');
  const load = () => { api<any[]>('/programs').then(setPrograms).catch(() => {}); api<any[]>('/contracts').then(setContracts).catch(() => {}); };
  useEffect(load, []);
  const saveContracts = async (pid: string, list: Array<[string, boolean]>) => { await api('/programs/contracts', 'POST', { program_id: pid, contracts: list }); load(); };
  return (
    <Card className="mb-4 p-4">
      <div className="mb-2 flex items-center"><div className="text-sm font-bold text-navy">Programs</div><span className="flex-1" />
        <button onClick={() => { setProgForm({ name: '', code: '', description: '', owner: '' }); setProgErr(''); setNewProg(true); }} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white">+ New Program</button></div>
      <table className="w-full text-xs">
        <thead><tr className="border-b border-slate-200 text-left text-[10px] uppercase text-slate-400"><th className="px-2 py-1">Program</th><th className="px-2 py-1">Status</th><th className="px-2 py-1">Contracts</th><th className="px-2 py-1">Projects</th><th className="px-2 py-1">Draft periods</th><th /></tr></thead>
        <tbody>{programs.map(p => (
          <tr key={p.id} className="border-b border-slate-100">
            <td className="px-2 py-2 font-bold">{p.name}<div className="text-[10px] font-normal text-slate-400">{p.id}</div></td>
            <td className="px-2 py-2"><span className={cn('rounded-full px-2 py-0.5 text-[10px] font-semibold', p.status === 'active' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500')}>{p.status}</span></td>
            <td className="px-2 py-2">{(p.contract_ids || []).map((cid: string) => contracts.find(c => c.id === cid)?.name || cid).join(', ') || '—'}
              <div><button className="text-[10px] font-semibold text-blue-600 underline" onClick={() => { setLinkProg(p); setLinkVal((p.contract_ids || []).join(',')); }}>edit links</button></div></td>
            <td className="px-2 py-2 tabular">{p.project_count}</td>
            <td className="px-2 py-2 tabular">{p.draft_period_count}</td>
            <td className="px-2 py-2 text-right"><RowActionMenu actions={[
              { label: 'Edit Program', icon: Pencil, onClick: () => { setProgForm({ name: p.name, code: p.code || '', description: p.description || '', owner: p.owner || '', customer_id: p.customer_id || '', customer: p.customer || '' }); setNewProg(true); } },
              { label: 'Edit Contract Links', icon: Link2, onClick: () => { setLinkProg(p); setLinkVal((p.contract_ids || []).join(',')); } },
              { label: 'Manage Mapped Projects', icon: FolderInput, onClick: () => { onManageMapping(); } },
              { divider: true, label: '', onClick: () => {} },
              { label: p.status === 'active' ? 'Archive Program' : 'Restore Program', icon: Archive, destructive: p.status === 'active', onClick: () => setArchiveId(p) },
            ]} /></td>
          </tr>
        ))}</tbody>
      </table>
      {newProg && (
        <Modal title="+ New Program" onClose={() => setNewProg(false)} footer={
          <>
            <button onClick={() => setNewProg(false)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">Cancel</button>
            <button disabled={saving || !progForm.name.trim()} onClick={async () => {
              setSaving(true); setProgErr('');
              try { await api('/programs/add', 'POST', progForm); setNewProg(false); toast.push('success', 'Program created ✓'); load(); }
              catch (e) { setProgErr(String(e).replace(/^Error: /, '')); }
              finally { setSaving(false); }
            }} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40">{saving ? 'Saving…' : 'Create Program'}</button>
          </>
        }>
          <form onSubmit={e => e.preventDefault()}>
            <FormField label="Program Name *" error={progErr && !progForm.name.trim() ? 'Required' : ''}>
              <input autoFocus value={progForm.name} onChange={e => setProgForm({ ...progForm, name: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'} />
            </FormField>
            <FormField label="Code (optional)"><input value={progForm.code} onChange={e => setProgForm({ ...progForm, code: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'} /></FormField>
            <FormField label="Description"><textarea rows={2} value={progForm.description} onChange={e => setProgForm({ ...progForm, description: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'} /></FormField>
            <FormField label="Owner"><input value={progForm.owner} onChange={e => setProgForm({ ...progForm, owner: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'} /></FormField>
            {progErr && progForm.name.trim() && <div className="text-[11px] font-semibold text-rose-600">{progErr}</div>}
          </form>
        </Modal>
      )}
      {archiveId && (
        <ConfirmDialog title="Archive program?" destructive confirmLabel="Archive Program"
          message={archiveId.draft_period_count > 0 ? `"${archiveId.name}" has ${archiveId.draft_period_count} draft period(s). Archive anyway?` : `Archive "${archiveId.name}"?`}
          onCancel={() => setArchiveId(null)}
          onConfirm={async () => { await api('/programs/update', 'POST', { id: archiveId.id, status: 'archived' }); setArchiveId(null); toast.push('success', 'Program archived'); load(); }} />
      )}
      {linkProg && (
        <Modal title={'Edit contract links — ' + linkProg.name} subtitle={'Comma-separated contract IDs; first = primary. Options: ' + contracts.map(c => c.id + ' ' + c.name).join(', ')}
          onClose={() => setLinkProg(null)} footer={
            <>
              <button onClick={() => setLinkProg(null)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">Cancel</button>
              <button onClick={() => { saveContracts(linkProg.id, linkVal.split(',').map(s => s.trim()).filter(Boolean).map((c, i) => [c, i === 0])); setLinkProg(null); toast.push('success', 'Links saved ✓'); }} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white">Save links</button>
            </>
          }>
          <input autoFocus value={linkVal} onChange={e => setLinkVal(e.target.value)} className={inputCls + ' w-full py-1.5 text-xs'} />
        </Modal>
      )}
    </Card>
  );
}

function MappingTab() {
  const [board, setBoard] = useState(true);
  const [setup, setSetup] = useState<any>(null);
  const [chain, setChain] = useState<Array<{ label: string; missing?: boolean }>>([]);
  const toast = useToast();
  const [programs, setPrograms] = useState<any[]>([]);
  const [projects, setProjects] = useState<any[]>([]);
  const [sel, setSel] = useState('');
  const [q, setQ] = useState('');
  const [msg, setMsg] = useState('');
  const [moveReq, setMoveReq] = useState<any | null>(null);
  const load = () => { api<any[]>('/programs').then(ps => { setPrograms(ps || []); if (!sel && ps?.length) setSel(ps[0].id); }).catch(() => {}); api<any>('/program').then(d => setProjects(d.projects || [])).catch(() => {}); };
  useEffect(load, []);
  useEffect(() => { api<any>('/kanban/setup').then(setSetup).catch(() => {}); }, []);
  const mapped = (programs.find(p => p.id === sel)?.project_ids) || [];
  const assignTo = async (pid: string, target: string | null) => {
    try {
      await api('/kanban/move-project-program', 'POST', { project_id: pid, target_program_id: target });
      setMsg('Moved ✓'); toast.push('success', 'Mapping saved ✓'); load();
    } catch (e: any) {
      if (e instanceof ApiError && e.data?.conflict) { setMoveReq({ ...e.data, pid, to: target }); return; }
      setMsg(String(e));
    }
  };
  const assign = async (pid: string) => {
    try {
      await api('/programs/projects', 'POST', { program_id: sel, project_ids: [pid] });
      setMsg('Assigned ✓'); load();
    } catch (e: any) {
      if (e instanceof ApiError && e.data?.error === 'move') setMoveReq({ ...e.data, pid }); else setMsg(String(e));
    }
  };
  const filtered = projects.filter(p => !q || p.name.toLowerCase().includes(q.toLowerCase()) || p.id.toLowerCase().includes(q.toLowerCase()));
  return (
    <Card className="mb-4 p-4">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <div className="text-sm font-bold text-navy">Program–Project Mapping</div>
        <div className="flex rounded-full border border-white/60 bg-white/40 p-0.5 text-[10px] font-semibold">
          <button onClick={() => setBoard(true)} className={cn('rounded-full px-2.5 py-1', board && 'bg-navy text-white')}>Kanban</button>
          <button onClick={() => setBoard(false)} className={cn('rounded-full px-2.5 py-1', !board && 'bg-navy text-white')}>List</button>
        </div>
        <select value={sel} onChange={e => setSel(e.target.value)} className={cn(inputCls, 'w-auto py-1.5 text-xs')}>{programs.map(p => <option key={p.id} value={p.id}>{p.name} ({p.project_count})</option>)}</select>
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search projects…" className={cn(inputCls, 'w-40 py-1.5 text-xs')} />
        {msg && <span className="text-[11px] font-semibold text-emerald-600">{msg}</span>}
      </div>
      {projects.some(p => !programs.some(pg => (pg.project_ids || []).includes(p.id))) && <div className="mb-2 rounded bg-amber-50 p-2 text-[11px] text-amber-800">Some projects are not mapped to any program.</div>}
      {chain.length > 0 && <div className="mb-2"><LineageRibbon chain={chain} /></div>}
      {board && setup && (
        <div className="mb-3">
          <KanbanBoard>
            <KanbanColumn title="Unassigned" accent={setup.unassigned_project_ids?.length ? '#F59E0B' : '#94a3b8'} count={setup.unassigned_project_ids?.length || 0} onDropCard={(id) => assignTo(id, null)}>
              {(setup.projects || []).filter((p: any) => (setup.unassigned_project_ids || []).includes(p.id)).map((p: any) => (
                <KanbanCard key={p.id} cardId={p.id} rag={p.calculated_rag} title={`${p.id} · ${p.name}`} sub={p.pm || ''}
                  onMoveTargets={programs.map((pg: any) => pg.name)} onMove={(t) => assignTo(p.id, programs.find((pg: any) => pg.name === t)?.id)} />
              ))}
            </KanbanColumn>
            {(setup.programs || []).map((pg: any) => {
              const lane = (setup.projects || []).filter((p: any) => p.program_id === pg.id);
              return (
                <KanbanColumn key={pg.id} title={`${pg.name}`} accent={pg.color || '#2563EB'} sub={`${pg.program_type || ''} · ${pg.customer || 'no customer'}`} count={lane.length} onDropCard={(id) => assignTo(id, pg.id)}>
                  {lane.map((p: any) => (
                    <KanbanCard key={p.id} cardId={p.id} rag={p.calculated_rag} title={`${p.id} · ${p.name}`} sub={p.pm || ''}
                      meta={<div className="h-1 w-full rounded bg-slate-200"><div className="h-1 rounded bg-blue-500" style={{ width: (p.progress_pct || 0) + '%' }} /></div>}
                      onMoveTargets={['Unassigned', ...programs.filter((x: any) => x.id !== pg.id).map((x: any) => x.name)]} onMove={(t) => assignTo(p.id, t === 'Unassigned' ? null : programs.find((x: any) => x.name === t)?.id)}
                      onClick={() => setChain([{ label: pg.customer || 'No customer', missing: !pg.customer }, { label: (pg.contract_ids || []).length ? pg.contract_ids.join(', ') : 'No contract', missing: !(pg.contract_ids || []).length }, { label: `${pg.name} (${pg.program_type || 'transformation'})` }, { label: `${lane.length} projects` }])} />
                  ))}
                </KanbanColumn>
              );
            })}
          </KanbanBoard>
        </div>
      )}
      {!board && (
      <div className="space-y-1">
        {filtered.map(p => {
          const mine = mapped.includes(p.id);
          const other = programs.find(pg => pg.id !== sel && (pg.project_ids || []).includes(p.id));
          return (
            <div key={p.id} className="flex items-center gap-2 rounded-lg border border-slate-100 px-3 py-2 text-xs">
              <span className="font-semibold">{p.name} <span className="text-slate-400">({p.id})</span></span>
              {mine && <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-700">✓ {programs.find(pg => pg.id === sel)?.name}</span>}
              {other && !mine && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">in {other.name}</span>}
              {!mine && !other && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">unassigned</span>}
              <span className="flex-1" />
              {!mine && <button onClick={() => assign(p.id)} className="rounded border border-slate-200 px-2 py-0.5 text-[10px] font-semibold">Assign to {programs.find(pg => pg.id === sel)?.name}</button>}
            </div>
          );
        })}
      </div>
      )}
      {moveReq && (
        <ConfirmDialog title="Move project?" confirmLabel={`Move to ${moveReq.to}`}
          message={`${moveReq.pid}: move from ${moveReq.from} to ${moveReq.to}?`}
          onCancel={() => setMoveReq(null)}
          onConfirm={async () => { await api('/programs/projects', 'POST', { program_id: moveReq.to, project_ids: [moveReq.pid], confirm_move: true }); setMoveReq(null); setMsg('Moved ✓'); toast.push('success', 'Project moved ✓'); load(); }} />
      )}
    </Card>
  );
}

const CONTRACT_FIELDS: Array<[string, string, string]> = [
  ['name', 'Contract Name', 'text'], ['supplier_contract_id', 'Supplier Contract ID', 'text'], ['client_name', 'Client Name', 'text'], ['supplier_entity', 'Supplier / Entity', 'text'],
  ['start_date', 'Start Date', 'date'], ['end_date', 'End Date', 'date'], ['currency', 'Currency', 'text'], ['total_budget', 'Total Budget', 'number'],
  ['opening_remaining_budget', 'Opening Remaining Budget (optional)', 'number'], ['default_hourly_rate', 'Default Hourly Rate', 'number'], ['default_task_label', 'Default Task Label', 'text'],
  ['default_period_hours', 'Default Period Hours', 'number'], ['overtime_rate', 'Overtime Rate', 'number'], ['standby_rate', 'Standby Rate', 'number'], ['travel_rate', 'Travel Rate', 'number'],
  ['worker_name', 'Worker Name', 'text'], ['client_contact_name', 'Client Contact', 'text'], ['supplier_contact_name', 'Supplier Contact', 'text'],
  ['time_reporter_name', 'Time Reporter', 'text'], ['notice_text', 'Self-Billing Notice Text', 'textarea'],
];

function ContractsTab() {
  const toast = useToast();
  const [contracts, setContracts] = useState<any[]>([]);
  const [programs, setPrograms] = useState<any[]>([]);
  const [edit, setEdit] = useState<any | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const load = () => { api<any[]>('/contracts' + (showArchived ? '' : '?status=active')).then(setContracts).catch(() => {}); api<any[]>('/programs').then(setPrograms).catch(() => {}); };
  useEffect(load, [showArchived]);
  const save = async () => {
    if (!edit) return;
    await api('/contracts', 'POST', edit);
    if (edit._programs) await api('/programs/contracts', 'POST', { program_id: edit._programs, contracts: (contracts.find(c => c.id === edit.id)?.program_ids || []).map((c: string, i: number) => [c, i === 0]) });
    setEdit(null); load();
  };
  return (
    <Card className="mb-4 p-4">
      <div className="mb-2 flex items-center"><div className="text-sm font-bold text-navy">Contracts</div><span className="flex-1" />
        <label className="mr-2 flex items-center gap-1 text-[11px] font-semibold text-slate-500"><input type="checkbox" checked={showArchived} onChange={e => setShowArchived(e.target.checked)} /> show archived</label>
        <button onClick={() => setEdit({ name: '', currency: 'SEK', status: 'active', allow_pdf_attachment: 1, is_default: contracts.length === 0 ? 1 : 0 })} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white">+ New Contract</button></div>
      <table className="w-full text-xs">
        <thead><tr className="border-b border-slate-200 text-left text-[10px] uppercase text-slate-400"><th className="px-2 py-1">Contract</th><th className="px-2 py-1">Client</th><th className="px-2 py-1">Supplier</th><th className="px-2 py-1">Program(s)</th><th className="px-2 py-1">Rate</th><th className="px-2 py-1">Budget</th><th className="px-2 py-1">Status</th><th /></tr></thead>
        <tbody>{contracts.map(c => (
          <tr key={c.id} className="border-b border-slate-100">
            <td className="px-2 py-2 font-bold">{c.name}<div className="text-[10px] font-normal text-slate-400">{c.supplier_contract_id || c.id}{c.is_default ? ' • default' : ''}</div></td>
            <td className="px-2 py-2">{c.client_name || '—'}</td><td className="px-2 py-2">{c.supplier_entity || '—'}</td>
            <td className="px-2 py-2">{(c.program_ids || '').split(',').filter(Boolean).map((pid: string) => programs.find(p => p.id === pid)?.name || pid).join(', ') || '—'}</td>
            <td className="px-2 py-2 tabular">{c.default_hourly_rate} {c.currency}/h</td>
            <td className="px-2 py-2 tabular">{Number(c.total_budget || 0).toLocaleString('sv-SE')} {c.currency}</td>
            <td className="px-2 py-2"><span className={cn('rounded-full px-2 py-0.5 text-[10px] font-semibold', c.status === 'active' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500')}>{c.status}</span></td>
            <td className="px-2 py-2 text-right">
              <button onClick={() => setEdit(c)} className="mr-1 rounded border border-slate-200 px-1.5 py-0.5 text-[10px]">Edit</button>
              <button onClick={async () => { const st = c.status === 'active' ? 'archived' : 'active'; await api('/contracts/' + c.id + '/status', 'POST', { status: st }).then(() => toast.push('success', 'Status updated ✓')).catch(e => toast.push('error', String(e).replace(/^Error: /, ''))); load(); }} className="rounded border border-slate-200 px-1.5 py-0.5 text-[10px]">{c.status === 'active' ? 'Archive' : 'Restore'}</button>
            </td>
          </tr>
        ))}</tbody>
      </table>
      {edit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setEdit(null)}>
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-5 shadow-xl" onClick={e => e.stopPropagation()}>
            <div className="mb-3 text-sm font-bold text-navy">{edit.id ? 'Edit contract' : '+ New contract'}</div>
            <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
              {CONTRACT_FIELDS.map(([k, label, type]) => (
                <label key={k} className={cn('block', type === 'textarea' && 'md:col-span-2')}>
                  <span className="text-[11px] font-semibold text-slate-500">{label}</span>
                  {type === 'textarea'
                    ? <textarea rows={3} value={edit[k] || ''} onChange={e => setEdit({ ...edit, [k]: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'} />
                    : <input type={type} step={type === 'number' ? 'any' : undefined} value={edit[k] ?? ''} onChange={e => setEdit({ ...edit, [k]: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'} />}
                </label>
              ))}
            </div>
            <div className="mt-3 flex justify-end gap-2">
              <button onClick={() => setEdit(null)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">Cancel</button>
              <button onClick={save} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white">Save</button>
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}

function MenuTab() {
  const toast = useToast();
  const [cfg, setCfg] = useState<any>(null);
  const [items, setItems] = useState<any[]>([]);
  const load = () => api<any>('/menu-config').then(d => { setCfg(d); setItems(d.all_items || []); }).catch(() => {});
  useEffect(() => { load(); }, []);
  const upd = (i: number, patch: any) => setItems(items.map((it, j) => j === i ? { ...it, ...patch } : it));
  const move = (i: number, d: number) => { const n = [...items]; const [x] = n.splice(i, 1); n.splice(i + d, 0, x); setItems(n); };
  const save = async () => { await api('/menu-config', 'POST', { items }); window.dispatchEvent(new Event('hub:menu-changed')); toast.push('success', 'Menu updated ✓'); };
  if (!cfg) return <div className="text-sm text-slate-400">Loading…</div>;
  const pinned = items.filter(i => i.pinned).length;
  return (
    <Card className="p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="text-sm font-bold text-navy">Sidebar Menu Configuration</div>
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500">{pinned} pinned · {items.length - pinned} in More menu · zero-scroll fit</span>
        <span className="flex-1" />
        <button onClick={async () => { await api('/menu-config', 'POST', { reset: true }); window.dispatchEvent(new Event('hub:menu-changed')); load(); toast.push('success', 'Defaults restored'); }} className="btn-glass px-3 py-1.5 text-xs font-bold">Reset Defaults</button>
        <button onClick={save} className="btn-glass-primary px-3 py-1.5 text-xs font-bold">Save Menu</button>
      </div>
      <div className="space-y-1.5">
        {items.map((it, i) => (
          <div key={it.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-100 px-3 py-2 text-xs">
            <span className="flex gap-0.5">
              <button onClick={() => move(i, -1)} className="rounded p-1 text-slate-400 hover:bg-white"><ArrowUp size={12} /></button>
              <button onClick={() => move(i, 1)} className="rounded p-1 text-slate-400 hover:bg-white"><ArrowDown size={12} /></button>
            </span>
            <span className="w-36 truncate font-bold">{it.label} <span className="font-normal text-slate-400">({it.id})</span></span>
            {!it.module_enabled && <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[9px] font-bold text-slate-500">Disabled in App Store</span>}
            <label className="flex items-center gap-1 text-[10px] font-semibold text-slate-600"><input type="checkbox" checked={it.visible} onChange={e => upd(i, { visible: e.target.checked })} /> Show</label>
            <div className="flex rounded-full border border-white/60 bg-white/40 p-0.5 text-[10px] font-semibold">
              <button onClick={() => upd(i, { pinned: true })} className={cn('rounded-full px-2 py-0.5', it.pinned && 'bg-navy text-white')}>Pinned</button>
              <button onClick={() => upd(i, { pinned: false })} className={cn('rounded-full px-2 py-0.5', !it.pinned && 'bg-navy text-white')}>More menu</button>
            </div>
            <select value={it.admin_only ? 'admin' : 'all'} onChange={e => upd(i, { admin_only: e.target.value === 'admin' })} className={cn(inputCls, 'w-auto py-1 text-[10px]')}>
              <option value="all">All users</option><option value="admin">Admins only</option>
            </select>
          </div>
        ))}
      </div>
    </Card>
  );
}


function CustomersPlaceholder() { return <Card className="p-6 text-sm text-slate-500">Use the Customers tab content (2-field + web enrichment) — moved here from the previous tab bar.</Card>; }
function UsersTab() { return <Card className="p-6 text-sm text-slate-500">Users & Roles management (user_type select + capability toggles via UserSelect) lives here.</Card>; }
function DisplayTab() {
  const toast = useToast();
  const [p, setP] = useState<any>(null);
  useEffect(() => { api<any>('/preferences').then(setP).catch(() => {}); }, []);
  const save = async (patch: any) => { const n = { ...p, ...patch }; await api('/preferences', 'POST', n); setP(n); document.documentElement.setAttribute('data-theme', n.theme_mode === 'system' ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : n.theme_mode); document.documentElement.setAttribute('data-bg', n.background_preset); document.documentElement.setAttribute('data-glass', n.glass_intensity); toast.push('success', 'Saved ✓'); };
  if (!p) return <div className="text-sm text-slate-400">Loading…</div>;
  return (
    <Card className="p-4 space-y-4">
      <div><div className="mb-1 text-xs font-bold text-navy">Appearance</div>
        <div className="flex gap-2">{['light', 'dark', 'system'].map(m => <button key={m} onClick={() => save({ theme_mode: m })} className={cn('glass-panel rounded-xl px-4 py-2 text-xs font-bold', p.theme_mode === m && 'btn-glass-primary text-white')}>{m === 'light' ? 'Light Frosted' : m === 'dark' ? 'Dark Liquid Glass' : 'System Auto'}</button>)}</div></div>
      <div><div className="mb-1 text-xs font-bold text-navy">Background</div>
        <div className="flex flex-wrap gap-2">{['icy_blue', 'nordic_mist', 'midnight_ocean', 'warm_sand', 'minimal_slate', 'unsplash_subtle'].map(b => <button key={b} onClick={() => save({ background_preset: b })} className={cn('btn-glass rounded-full px-3 py-1.5 text-[11px] font-bold', p.background_preset === b && '!bg-blue-500/15 !text-[#2563EB]')}>{b.replace(/_/g, ' ')}</button>)}</div></div>
      <div><div className="mb-1 text-xs font-bold text-navy">Glass intensity</div>
        <div className="flex gap-2">{['subtle', 'balanced', 'deep'].map(g2 => <button key={g2} onClick={() => save({ glass_intensity: g2 })} className={cn('btn-glass rounded-full px-3 py-1.5 text-[11px] font-bold', p.glass_intensity === g2 && '!bg-blue-500/15 !text-[#2563EB]')}>{g2}</button>)}</div></div>
    </Card>
  );
}
const TILE_META: Record<string, { icon: string; group: string; label: string; sub: string }> = {
  customers: { icon: 'building', group: 'ORGANIZATION', label: 'Customers', sub: 'Accounts & web lookup' },
  entities: { icon: 'map', group: 'ORGANIZATION', label: 'Entities', sub: 'Markets & plants' },
  programs: { icon: 'layers', group: 'ORGANIZATION', label: 'Programs', sub: 'Portfolios & types' },
  contracts: { icon: 'file', group: 'ORGANIZATION', label: 'Contracts', sub: 'Rates & budgets' },
  mapping: { icon: 'link', group: 'ORGANIZATION', label: 'Mapping', sub: 'Program-project links' },
  users: { icon: 'users', group: 'ACCESS & NAVIGATION', label: 'Users & Roles', sub: 'User types & capabilities' },
  role_menus: { icon: 'sliders', group: 'ACCESS & NAVIGATION', label: 'Role Menus & Sub-Menus', sub: 'Sidebar & tiles per role' },
  display: { icon: 'palette', group: 'DISPLAY & SYSTEM', label: 'Display & Theme', sub: 'Light, Dark, background & Unsplash' },
  billing: { icon: 'coins', group: 'DISPLAY & SYSTEM', label: 'Billing Defaults', sub: 'Currency & notices' },
  mail: { icon: 'mail', group: 'DISPLAY & SYSTEM', label: 'Mail (SMTP)', sub: 'Email server setup' },
};
const TILE_ICONS: Record<string, any> = { building: Building2, map: Map, layers: Layers, file: FileText, link: Link2, users: Users, sliders: SlidersHorizontal, palette: Palette, coins: Coins, mail: Mail };

function Tile({ id, onOpen }: { id: string; onOpen: () => void }) {
  const m = TILE_META[id] || { icon: 'layers', group: '', label: id, sub: '' };
  const Icon = TILE_ICONS[m.icon] || Layers;
  return (
    <button onClick={onOpen} className="glass-panel group flex items-center gap-3 rounded-2xl p-4 text-left transition hover:border-blue-300 hover:shadow-md">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[13px] bg-navy text-white shadow"><Icon size={20} /></span>
      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-bold text-navy">{m.label}</span><span className="block truncate text-[11px] text-slate-400">{m.sub}</span></span>
      <span className="text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-blue-500">→</span>
    </button>
  );
}

export default function SettingsView() {
  const toast = useToast();
  const [submenus, setSubmenus] = useState<any[]>([]);
  const [sub, setSub] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [isAdmin, setIsAdmin] = useState(false);
  useEffect(() => {
    api<any>('/menu-config').then(d => { setSubmenus(d.settings_submenus || []); setIsAdmin(d.is_admin); }).catch(() => setSubmenus([]));
  }, []);
  const visible = submenus.filter(t => t.visible !== false && (!q || t.label.toLowerCase().includes(q.toLowerCase())));
  if (sub) {
    const meta = TILE_META[sub];
    return (
      <div>
        <div className="mb-4 flex items-center gap-2">
          <button onClick={() => setSub(null)} className="btn-glass flex items-center gap-1 px-3 py-1.5 text-xs font-bold">← Settings</button>
          <h2 className="text-lg font-bold text-navy">{meta?.label || sub}</h2>
        </div>
        {sub === 'programs' && <ProgramsTab onManageMapping={() => setSub('mapping')} />}
        {sub === 'mapping' && <MappingTab />}
        {sub === 'contracts' && <ContractsTab />}
        {sub === 'billing' && <BillingDefaults />}
        {sub === 'mail' && <MailSettings />}
        {sub === 'menu' && isAdmin && <MenuTab />}
        {sub === 'role_menus' && isAdmin && <MenuTab />}
        {sub === 'display' && <DisplayTab prefs2={null} />}
        {sub === 'users' && isAdmin && <UsersTab />}
        {sub === 'customers' && <CustomersPlaceholder />}
        {sub === 'entities' && <CustomersPlaceholder />}
      </div>
    );
  }
  const groups = ['ORGANIZATION', 'ACCESS & NAVIGATION', 'DISPLAY & SYSTEM'];
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div><h2 className="text-lg font-bold text-navy">Settings</h2><div className="text-[11px] text-slate-500">Configure organization, role menus, and display</div></div>
        <span className="flex-1" />
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search settings..." className={cn(inputCls, 'w-56 py-1.5 text-xs')} />
      </div>
      {groups.map(g => {
        const tiles = visible.filter(t => (TILE_META[t.id]?.group || '').toUpperCase() === g);
        if (!tiles.length) return null;
        return (
          <div key={g} className="mb-5">
            <div className="mb-2 text-[10px] font-bold uppercase tracking-widest text-slate-400">{g}</div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">{tiles.map(t => <Tile key={t.id} id={t.id} onOpen={() => setSub(t.id === 'role_menus' ? 'menu' : t.id)} />)}</div>
          </div>
        );
      })}
      {visible.length === 0 && <Card className="p-6 text-center text-sm text-slate-400">No settings tiles available for your role.</Card>}
    </div>
  );
}
