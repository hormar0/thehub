import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { Card, inputCls } from '../ui';
import { ConfirmDialog, useToast } from '../Dialog';

export default function DecisionsView() {
  const toast = useToast();
  const [rows, setRows] = useState<any[] | null>(null);
  const [err, setErr] = useState('');
  const [edit, setEdit] = useState<any | null>(null);
  const [delId, setDelId] = useState<string | null>(null);
  const load = () => api<any[]>('/ledger').then(setRows).catch(e => setErr(String(e)));
  useEffect(() => { load(); }, []);
  const save = async () => {
    if (!edit) return;
    if (edit.id) await api('/ledger/update', 'POST', edit); else await api('/ledger/add', 'POST', edit);
    setEdit(null); load();
  };
  const del = async (id: string) => setDelId(id);
  return (
    <div>
      <div className="mb-3 flex items-center">
        <h2 className="text-lg font-bold text-navy">Decisions & conditions</h2>
        <span className="flex-1" />
        <button onClick={() => setEdit({ title: '', description: '', owner: '', needed_by: '', status: 'open', blocks: '', decision: '' })} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white">+ New decision</button>
      </div>
      {err && <div className="mb-2 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{err}</div>}
      <Card className="overflow-x-auto p-0">
        <table className="w-full min-w-[800px] text-xs">
          <thead><tr className="border-b border-slate-200 text-left text-[10px] uppercase text-slate-400">
            {['ID', 'Title', 'Status', 'Owner', 'Needed by', ''].map(h => <th key={h} className="px-3 py-2">{h}</th>)}
          </tr></thead>
          <tbody>
            {(rows || []).map(r => (
              <tr key={r.id} className="border-b border-slate-100">
                <td className="px-3 py-2">{r.id}</td><td className="px-3 py-2 font-semibold">{r.title}</td>
                <td className="px-3 py-2">{r.status === 'closed'
                  ? <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">Closed</span>
                  : <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">Open</span>}</td>
                <td className="px-3 py-2">{r.owner}</td><td className="px-3 py-2 tabular">{r.needed_by}</td>
                <td className="px-3 py-2 text-right">
                  <button onClick={() => setEdit(r)} className="mr-2 rounded border border-slate-200 px-1.5 py-0.5 text-[10px]">Edit</button>
                  <button onClick={() => del(r.id)} className="rounded border border-rose-300 px-1.5 py-0.5 text-[10px] text-rose-600">Delete</button>
                </td>
              </tr>
            ))}
            {rows && rows.length === 0 && <tr><td colSpan={6} className="px-3 py-4 text-center text-slate-400">No decisions yet — click + New decision.</td></tr>}
          </tbody>
        </table>
      </Card>
      {delId && (
        <ConfirmDialog title="Delete decision?" destructive confirmLabel="Delete" message="This decision will be permanently removed."
          onCancel={() => setDelId(null)}
          onConfirm={async () => { await api('/ledger/delete', 'POST', { id: delId }); setDelId(null); toast.push('success', 'Decision deleted'); load(); }} />
      )}
      {edit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setEdit(null)}>
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-xl" onClick={e => e.stopPropagation()}>
            <div className="mb-3 text-sm font-bold text-navy">{edit.id ? 'Edit decision' : '+ New decision'}</div>
            <input placeholder="Title" value={edit.title || ''} onChange={e => setEdit({ ...edit, title: e.target.value })} className={inputCls + ' mb-2 w-full py-1.5 text-xs'} />
            <textarea placeholder="Description" value={edit.description || ''} onChange={e => setEdit({ ...edit, description: e.target.value })} className={inputCls + ' mb-2 w-full py-1.5 text-xs'} rows={3} />
            <div className="grid grid-cols-2 gap-2">
              <input placeholder="Owner" value={edit.owner || ''} onChange={e => setEdit({ ...edit, owner: e.target.value })} className={inputCls + ' py-1.5 text-xs'} />
              <input placeholder="Needed by (YYYY-MM-DD)" value={edit.needed_by || ''} onChange={e => setEdit({ ...edit, needed_by: e.target.value })} className={inputCls + ' py-1.5 text-xs'} />
              <select value={edit.status || 'open'} onChange={e => setEdit({ ...edit, status: e.target.value })} className={inputCls + ' py-1.5 text-xs'}>
                <option value="open">Open</option><option value="closed">Closed</option>
              </select>
              <input placeholder="Blocks" value={edit.blocks || ''} onChange={e => setEdit({ ...edit, blocks: e.target.value })} className={inputCls + ' py-1.5 text-xs'} />
            </div>
            <textarea placeholder="Decision / outcome" value={edit.decision || ''} onChange={e => setEdit({ ...edit, decision: e.target.value })} className={inputCls + ' mt-2 w-full py-1.5 text-xs'} rows={2} />
            <div className="mt-3 flex justify-end gap-2">
              <button onClick={() => setEdit(null)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">Cancel</button>
              <button onClick={save} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white">Save</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
