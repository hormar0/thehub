import { useCallback, useEffect, useState } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import { api } from '../../lib/api';
import { Card, EmptyState, ErrorState, LoadingState, inputCls } from '../ui';
import { ConfirmDialog, FormField, Modal, useToast } from '../Dialog';
import RowActionMenu from '../RowActionMenu';
import UserSelect from '../UserSelect';

export default function DecisionsView() {
  const toast = useToast();
  const [rows, setRows] = useState<any[] | null>(null);
  const [error, setError] = useState('');
  const [edit, setEdit] = useState<any | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api<any[]>('/ledger').then(setRows).catch(reason => setError(String(reason))), []);
  useEffect(() => { load(); }, [load]);
  const save = async () => {
    if (!edit?.title?.trim()) return;
    setBusy(true);
    setError('');
    try {
      await api(edit.id ? '/ledger/update' : '/ledger/add', 'POST', edit);
      setEdit(null);
      toast.push('success', 'Decision saved');
      load();
    } catch (reason) { setError(String(reason)); } finally { setBusy(false); }
  };
  return (
    <div className="min-w-0">
      <div className="mb-3 flex items-center gap-2"><h2 className="text-lg font-bold text-navy">Decisions & conditions</h2><span className="flex-1" /><button type="button" onClick={() => setEdit({ title: '', description: '', owner: '', needed_by: '', status: 'open', blocks: '', decision: '' })} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white">+ New decision</button></div>
      {error && <div className="mb-2"><ErrorState message={error} /></div>}
      {!rows && !error ? <LoadingState /> : rows?.length === 0 ? <EmptyState>No decisions yet. Create one with + New decision.</EmptyState> : <Card className="min-w-0 overflow-hidden p-0"><div className="max-w-full overflow-x-auto"><table className="w-full min-w-[800px] text-xs"><thead><tr className="border-b border-slate-200 text-left text-[10px] uppercase text-slate-400">{['ID', 'Title', 'Status', 'Owner', 'Needed by', ''].map(header => <th key={header} className="px-3 py-2">{header}</th>)}</tr></thead><tbody>{rows?.map(row => <tr key={row.id} className="border-b border-slate-100"><td className="px-3 py-2">{row.id}</td><td className="px-3 py-2 font-semibold">{row.title}</td><td className="px-3 py-2"><span className={row.status === 'closed' ? 'rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700' : 'rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800'}>{row.status === 'closed' ? 'Closed' : 'Open'}</span></td><td className="px-3 py-2">{row.owner || '—'}</td><td className="px-3 py-2 tabular">{row.needed_by || '—'}</td><td className="px-3 py-2 text-right"><RowActionMenu label={`Actions for ${row.id}`} actions={[{ label: 'Edit', icon: Pencil, onClick: () => setEdit({ ...row }) }, { label: 'Delete', icon: Trash2, destructive: true, divider: true, onClick: () => setDeleteId(row.id) }]} /></td></tr>)}</tbody></table></div></Card>}
      {deleteId && <ConfirmDialog title="Delete decision?" destructive confirmLabel="Delete" message="This decision will be permanently removed." onCancel={() => setDeleteId(null)} onConfirm={async () => { try { await api('/ledger/delete', 'POST', { id: deleteId }); setDeleteId(null); toast.push('success', 'Decision deleted'); load(); } catch (reason) { setError(String(reason)); setDeleteId(null); } }} />}
      {edit && <Modal title={edit.id ? 'Edit decision' : 'New decision'} onClose={() => setEdit(null)} wide footer={<><button type="button" onClick={() => setEdit(null)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">Cancel</button><button type="button" disabled={busy || !edit.title?.trim()} onClick={save} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40">{busy ? 'Saving…' : 'Save'}</button></>}>
        <FormField label="Title *"><input autoFocus value={edit.title || ''} onChange={event => setEdit({ ...edit, title: event.target.value })} className={inputCls + ' py-1.5 text-xs'} /></FormField>
        <FormField label="Description"><textarea value={edit.description || ''} onChange={event => setEdit({ ...edit, description: event.target.value })} className={inputCls + ' py-1.5 text-xs'} rows={3} /></FormField>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2"><FormField label="Owner"><UserSelect ariaLabel="Decision owner" value={edit.owner || ''} onChange={value => setEdit({ ...edit, owner: value })} /></FormField><FormField label="Needed by"><input aria-label="Needed by" type="date" value={edit.needed_by || ''} onChange={event => setEdit({ ...edit, needed_by: event.target.value })} className={inputCls + ' py-1.5 text-xs'} /></FormField><FormField label="Status"><select value={edit.status || 'open'} onChange={event => setEdit({ ...edit, status: event.target.value })} className={inputCls + ' py-1.5 text-xs'}><option value="open">Open</option><option value="closed">Closed</option></select></FormField><FormField label="Blocks"><input value={edit.blocks || ''} onChange={event => setEdit({ ...edit, blocks: event.target.value })} className={inputCls + ' py-1.5 text-xs'} /></FormField></div>
        <FormField label="Decision / outcome"><textarea value={edit.decision || ''} onChange={event => setEdit({ ...edit, decision: event.target.value })} className={inputCls + ' mt-2 py-1.5 text-xs'} rows={2} /></FormField>
      </Modal>}
    </div>
  );
}
