import { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { Card } from '../ui';

const PHASES = ['Discover', 'Prepare', 'Explore', 'Realize', 'Deploy', 'Run', 'Closed'];

export default function RoadmapView() {
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    Promise.all([api('/roadmap'), api('/sapphases')])
      .then(([r, sp]: any[]) => setData({ ...r, sapph: sp }))
      .catch(e => setErr(String(e)));
  }, []);
  const { pmin, pmax } = useMemo(() => {
    const all = (data?.sapph || []).flatMap((s: any) => [s.start_date, s.end_date]).filter(Boolean);
    return { pmin: all.sort()[0] || '2026-01-01', pmax: all.sort().reverse()[0] || '2027-12-31' };
  }, [data]);
  const pct = (d: string) => {
    const a = new Date(pmin).getTime(), b = new Date(pmax).getTime(), x = new Date(d).getTime();
    return Math.max(0, Math.min(100, ((x - a) / Math.max(1, b - a)) * 100));
  };
  if (err) return <div className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{err}</div>;
  if (!data) return <div className="text-sm text-slate-400">Loading roadmap…</div>;
  const months: string[] = [];
  { const c = new Date(pmin); const e = new Date(pmax); while (c <= e) { months.push(c.toISOString().slice(0, 7)); c.setMonth(c.getMonth() + 1); } }
  return (
    <Card className="overflow-x-auto p-4">
      <h2 className="mb-3 text-lg font-bold text-navy">Program roadmap</h2>
      <div className="min-w-[900px]">
        <div className="relative mb-2 h-8 border-b border-slate-200">
          {months.map(m => <div key={m} className="absolute top-0 h-full border-l border-slate-200 pl-1 text-[9px] text-slate-400" style={{ left: pct(m + '-01') + '%' }}>{m}</div>)}
          {(data.phases || []).map((p: any) => (
            <div key={p.id} className="absolute top-5 truncate rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-900"
              style={{ left: pct(p.start_date) + '%', width: Math.max(4, pct(p.end_date) - pct(p.start_date)) + '%' }}>{p.name}</div>
          ))}
        </div>
        {data.projects.map((p: any) => {
          const bars = (data.sapph || []).filter((s: any) => s.project_id === p.id).sort((a: any, b: any) => a.start_date.localeCompare(b.start_date));
          return (
            <div key={p.id} className="grid grid-cols-[180px_1fr] items-center gap-2 border-b border-slate-100 py-2">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-bold text-navy">
                  <span className={`inline-block h-2.5 w-2.5 rounded-full ${p.light === 'green' ? 'bg-emerald-500' : p.light === 'amber' ? 'bg-amber-500' : 'bg-rose-500'}`} />
                  {p.name}
                </div>
                <div className="text-[10px] text-slate-400">{p.project_type}</div>
              </div>
              <div className="relative h-[104px] rounded-lg bg-slate-50">
                {bars.map((s: any) => {
                  const i = PHASES.indexOf(s.phase);
                  const cur = PHASES.indexOf(p.sap_phase);
                  const bg = s.phase === 'Closed' ? '#94a3b8' : s.phase === p.sap_phase ? 'linear-gradient(90deg,#5b8def,#7f6fd0)' : i < cur ? '#1e3a6e' : 'rgba(140,180,255,.4)';
                  return (
                    <div key={s.phase} title={`${s.phase} ${s.start_date} → ${s.end_date}`}
                      className="absolute flex items-center overflow-hidden rounded-md border border-white/20"
                      style={{ left: pct(s.start_date) + '%', width: Math.max(2, pct(s.end_date) - pct(s.start_date)) + '%', top: '6px', bottom: '6px', background: bg }}>
                      <span className="truncate px-1.5 text-[10px] font-semibold text-white">{s.phase}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}
