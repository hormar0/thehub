import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { Card, inputCls } from '../ui';
import { Modal, ConfirmDialog, FormField, useToast } from '../Dialog';

export default function ProgramsSettings() {
  const toast = useToast();
  const [programs, setPrograms] = useState<any[]>([]);
  const [projects, setProjects] = useState<any[]>([]);
  const [newName, setNewName] = useState('');
  const [msg, setMsg] = useState('');
  const [renameP, setRenameP] = useState<any | null>(null);
  const [renameVal, setRenameVal] = useState('');
  const [delP, setDelP] = useState<any | null>(null);
  const [assignPr, setAssignPr] = useState<any | null>(null);
  const [assignVal, setAssignVal] = useState('');
  const load = () => {
    api<any[]>('/programs').then(setPrograms).catch(() => {});
    api<any>('/program').then(d => setProjects(d.projects || [])).catch(() => {});
  };
  useEffect(() => { load(); }, []);
  const add = async () => {
    if (!newName.trim()) return;
    await api('/programs/add', 'POST', { name: newName.trim() });
    setNewName(''); setMsg('Program added ✓'); toast.push('success', 'Program added ✓'); load();
  };
  const del = (p: any) => { if (p.id !== 'PRG-01') setDelP(p); };
  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="mb-2 text-sm font-bold text-navy">Programs</div>
        <div className="flex gap-2">
          <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="New program name…" className={inputCls} />
          <button onClick={add} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white">+ Add program</button>
        </div>
        {msg && <div className="mt-2 text-xs font-semibold text-emerald-600">{msg}</div>}
        <table className="mt-3 w-full text-xs">
          <thead><tr className="border-b border-slate-200 text-left text-[10px] uppercase text-slate-400"><th className="px-2 py-1">ID</th><th className="px-2 py-1">Name</th><th className="px-2 py-1">Projects</th><th /></tr></thead>
          <tbody>
            {programs.map(p => (
              <tr key={p.id} className="border-b border-slate-100">
                <td className="px-2 py-1">{p.id}</td><td className="px-2 py-1 font-semibold">{p.name}</td><td className="px-2 py-1 tabular">{p.project_count}</td>
                <td className="px-2 py-1 text-right">
                  <button onClick={() => { setRenameP(p); setRenameVal(p.name); }} className="mr-2 rounded border border-slate-200 px-1.5 py-0.5 text-[10px]">Rename</button>
                  {p.id !== 'PRG-01' && <button onClick={() => del(p)} className="rounded border border-rose-300 px-1.5 py-0.5 text-[10px] text-rose-600">Delete</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <Card className="p-4">
        <div className="mb-2 text-sm font-bold text-navy">Projects → program assignment</div>
        <table className="w-full text-xs">
          <thead><tr className="border-b border-slate-200 text-left text-[10px] uppercase text-slate-400"><th className="px-2 py-1">Project</th><th className="px-2 py-1">Program</th><th /></tr></thead>
          <tbody>
            {projects.map(pr => (
              <tr key={pr.id} className="border-b border-slate-100">
                <td className="px-2 py-1">{pr.id} · {pr.name}</td>
                <td className="px-2 py-1">{pr.program_id || 'PRG-01'}</td>
                <td className="px-2 py-1 text-right"><button onClick={() => { setAssignPr(pr); setAssignVal(pr.program_id || 'PRG-01'); }} className="rounded border border-slate-200 px-1.5 py-0.5 text-[10px]">Assign…</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      {renameP && (
        <Modal title="Rename program" onClose={() => setRenameP(null)} footer={
          <>
            <button onClick={() => setRenameP(null)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">Cancel</button>
            <button onClick={async () => { await api('/programs/update', 'POST', { id: renameP.id, name: renameVal }); setRenameP(null); toast.push('success', 'Renamed ✓'); load(); }} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white">Save</button>
          </>
        }>
          <FormField label="Program name"><input autoFocus value={renameVal} onChange={e => setRenameVal(e.target.value)} className={inputCls + ' w-full py-1.5 text-xs'} /></FormField>
        </Modal>
      )}
      {delP && (
        <ConfirmDialog title="Delete program?" destructive confirmLabel="Delete"
          message={`Delete "${delP.name}"? Its projects move to the default program.`}
          onCancel={() => setDelP(null)}
          onConfirm={async () => { await api('/programs/delete', 'POST', { id: delP.id }); setDelP(null); toast.push('success', 'Program deleted'); load(); }} />
      )}
      {assignPr && (
        <Modal title={'Assign ' + assignPr.id} subtitle={'Programs: ' + programs.map(p => p.id).join(', ')} onClose={() => setAssignPr(null)} footer={
          <>
            <button onClick={() => setAssignPr(null)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">Cancel</button>
            <button onClick={async () => { await api('/programs/assign', 'POST', { project_id: assignPr.id, program_id: assignVal }); setAssignPr(null); setMsg(`Assigned ${assignPr.id} → ${assignVal} ✓`); toast.push('success', 'Assigned ✓'); load(); }} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white">Assign</button>
          </>
        }>
          <input autoFocus value={assignVal} onChange={e => setAssignVal(e.target.value)} className={inputCls + ' w-full py-1.5 text-xs'} />
        </Modal>
      )}
    </div>
  );
}
