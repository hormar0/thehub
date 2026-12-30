import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { Card, EmptyState, ErrorState, LoadingState } from '../ui';
import { useHub } from '../../store/HubContext';

export default function ProjectsView() {
  const { dispatch } = useHub();
  const [programs, setPrograms] = useState<any[] | null>(null);
  const [projects, setProjects] = useState<any[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    Promise.all([api<any[]>('/programs'), api<any>('/program')]).then(([programData, projectData]) => {
      if (!active) return;
      setPrograms(programData);
      setProjects(projectData.projects || []);
    }).catch(reason => { if (active) setError(String(reason)); });
    return () => { active = false; };
  }, []);
  const rag = (light: string) => light === 'green' ? 'bg-emerald-500' : light === 'amber' ? 'bg-amber-500' : 'bg-rose-500';
  const open = (projectId: string) => dispatch({ type: 'openProject', projectId });
  const inProgram = (project: any, program: any) => (program.project_ids || []).includes(project.id) || (!program.project_ids && (project.program_id || 'PRG-01') === program.id);
  return (
    <div className="min-w-0">
      <h2 className="mb-1 text-lg font-bold text-navy">Projects by program</h2>
      <p className="mb-3 text-xs text-slate-500">Open a project to view its live dashboard.</p>
      {error && <ErrorState message={error} />}
      {!programs && !error ? <LoadingState /> : programs?.length === 0 ? <EmptyState>No programs yet.</EmptyState> : programs?.map(program => {
        const rows = projects.filter(project => inProgram(project, program));
        return (
          <Card key={program.id} className="mb-4 min-w-0 overflow-hidden p-0">
            <div className="flex items-center gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2"><span className="text-[10px] font-extrabold uppercase tracking-wider text-navy">◆ {program.name}</span><span className="rounded-full bg-navy/10 px-1.5 py-0.5 text-[10px] font-bold text-navy tabular">{rows.length}</span></div>
            {rows.length === 0 ? <div className="p-4"><EmptyState>No projects in this program.</EmptyState></div> : <div className="max-w-full overflow-x-auto"><table className="w-full min-w-[760px] text-xs"><thead><tr className="border-b border-slate-100 text-left text-[10px] uppercase text-slate-400">{['Project', 'Type', 'RAG', 'Start', 'End', 'PM', 'Trend'].map(header => <th key={header} className="px-4 py-1.5">{header}</th>)}</tr></thead><tbody>{rows.map(project => (
              <tr key={project.id} role="link" tabIndex={0} aria-label={`Open ${project.name} dashboard`} onClick={() => open(project.id)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open(project.id); } }} className="cursor-pointer border-b border-slate-50 outline-none hover:bg-slate-50 focus-visible:bg-blue-50">
                <td className="px-4 py-2 font-bold text-navy">{project.name} <span className="font-normal text-slate-400">({project.id})</span></td><td className="px-4 py-2">{project.project_type}</td><td className="px-4 py-2"><span role="img" aria-label={`${project.light} status`} className={`inline-block h-2.5 w-2.5 rounded-full ${rag(project.light)}`} /></td><td className="px-4 py-2 tabular">{project.start_date}</td><td className="px-4 py-2 tabular">{project.end_date}</td><td className="px-4 py-2">{project.pm || '—'}</td><td className="px-4 py-2" aria-label={project.trend || 'stable'}>{project.trend === 'up' ? '▲' : project.trend === 'down' ? '▼' : '▶'}</td>
              </tr>
            ))}</tbody></table></div>}
          </Card>
        );
      })}
    </div>
  );
}
