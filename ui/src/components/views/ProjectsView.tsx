import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { Card } from '../ui';
import { useHub } from '../../store/HubContext';

export default function ProjectsView() {
  const { dispatch } = useHub();
  const [programs, setPrograms] = useState<any[]>([]);
  const [projects, setProjects] = useState<any[]>([]);
  useEffect(() => {
    api<any[]>('/programs').then(setPrograms).catch(() => {});
    api<any>('/program').then(d => setProjects(d.projects || [])).catch(() => {});
  }, []);
  const rag = (l: string) => l === 'green' ? 'bg-emerald-500' : l === 'amber' ? 'bg-amber-500' : 'bg-rose-500';
  return (
    <div>
      <h2 className="mb-3 text-lg font-bold text-navy">Projects by program <span className="text-xs font-medium text-slate-400">(click a project for its charter)</span></h2>
      {programs.map(pg => (
        <Card key={pg.id} className="mb-4 p-0 overflow-hidden">
          <div className="flex items-center gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-navy">◆ {pg.name}</span>
            <span className="rounded-full bg-navy/10 px-1.5 py-0.5 text-[10px] font-bold text-navy tabular">{projects.filter(p => (p.program_id || 'PRG-01') === pg.id).length}</span>
          </div>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-100 text-left text-[10px] uppercase text-slate-400">
                {['Project', 'Type', 'RAG', 'Start', 'End', 'PM', 'Trend'].map(h => <th key={h} className="px-4 py-1.5">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {projects.filter(p => (p.program_id || 'PRG-01') === pg.id).map(p => (
                <tr key={p.id} onClick={() => dispatch({ type: 'select', id: p.id })} className="cursor-pointer border-b border-slate-50 hover:bg-slate-50">
                  <td className="px-4 py-2 font-bold text-navy">{p.name} <span className="font-normal text-slate-400">({p.id})</span></td>
                  <td className="px-4 py-2">{p.project_type}</td>
                  <td className="px-4 py-2"><span className={`inline-block h-2.5 w-2.5 rounded-full ${rag(p.light)}`} /></td>
                  <td className="px-4 py-2 tabular">{p.start_date}</td>
                  <td className="px-4 py-2 tabular">{p.end_date}</td>
                  <td className="px-4 py-2">{p.pm || '—'}</td>
                  <td className="px-4 py-2">{p.trend === 'up' ? '▲' : p.trend === 'down' ? '▼' : '▶'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      ))}
    </div>
  );
}
