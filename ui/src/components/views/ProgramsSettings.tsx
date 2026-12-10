import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { Card, inputCls } from '../ui';

export default function ProgramsSettings() {
  const [programs, setPrograms] = useState<any[]>([]);
  const [projects, setProjects] = useState<any[]>([]);
  const [newName, setNewName] = useState('');
  const [msg, setMsg] = useState('');
  const load = () => {
    api<any[]>('/programs').then(setPrograms).catch(() => {});
    api<any>('/program').then(d => setProjects(d.projects || [])).catch(() => {});
  };
  useEffect(load, []);
  const add = async () => {
    if (!newName.trim()) return;
    await api('/programs/add', 'POST', { name: newName.trim() });
    setNewName(''); setMsg('Program added ✓'); load();
  };
  const rename = async (p: any) => {
    const name = prompt('Program name', p.name);
    if (name) { await api('/programs/update', 'POST', { id: p.id, name }); load(); }
  };
  const del = async (p: any) => {
    if (p.id === 'PRG-01') return;
    if (confirm(`Delete program "${p.name}"? Its projects move to the default program.`)) {
      await api('/programs/delete', 'POST', { id: p.id }); load();
    }
  };
  const assign = async (pr: any) => {
    const pid = prompt('Assign to program ID (' + programs.map(p => p.id).join(', ') + ')', pr.program_id || 'PRG-01');
    if (pid) { await api('/programs/assign', 'POST', { project_id: pr.id, program_id: pid }); setMsg(`Assigned ${pr.id} → ${pid} ✓`); load(); }
  };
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
                  <button onClick={() => rename(p)} className="mr-2 rounded border border-slate-200 px-1.5 py-0.5 text-[10px]">Rename</button>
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
                <td className="px-2 py-1 text-right"><button onClick={() => assign(pr)} className="rounded border border-slate-200 px-1.5 py-0.5 text-[10px]">Assign…</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
