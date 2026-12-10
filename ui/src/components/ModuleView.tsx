import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { Card } from './ui';
import { cn } from '../utils';

// Native in-shell view for a PR1 module: fetches its API and renders a clean table/cards.
export default function ModuleView({ endpoint, title, columns, onRow }: {
  endpoint: string; title: string; columns: Array<{ key: string; label: string }>; onRow?: (row: any) => void;
}) {
  const [rows, setRows] = useState<any[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    api<any>(endpoint).then(d => setRows(Array.isArray(d) ? d : d.entries || d.projects || d.gates || d.risks || d.deliverables || []))
      .catch(e => setErr(String(e)));
  }, [endpoint]);
  return (
    <div>
      <h2 className="mb-3 text-lg font-bold text-navy">{title}</h2>
      {err && <div className="mb-2 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{err}</div>}
      <Card className="overflow-x-auto p-0">
        <table className="w-full min-w-[700px] text-xs">
          <thead>
            <tr className="border-b border-slate-200 text-left text-[10px] uppercase tracking-wide text-slate-400">
              {columns.map(c => <th key={c.key} className="px-3 py-2">{c.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {(rows || []).map((r, i) => (
              <tr key={r.id || i} className={cn("border-b border-slate-100", onRow && "cursor-pointer hover:bg-slate-50")} onClick={() => onRow?.(r)}>
                {columns.map(c => <td key={c.key} className="px-3 py-2">{String(r[c.key] ?? '—')}</td>)}
              </tr>
            ))}
            {rows && rows.length === 0 && <tr><td colSpan={columns.length} className="px-3 py-4 text-center text-slate-400">No data.</td></tr>}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
