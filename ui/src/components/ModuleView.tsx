import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { Card, EmptyState, ErrorState, LoadingState } from './ui';
import { cn } from '../utils';

export default function ModuleView({ endpoint, title, columns, onRow }: {
  endpoint: string;
  title: string;
  columns: Array<{ key: string; label: string }>;
  onRow?: (row: any) => void;
}) {
  const [rows, setRows] = useState<any[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setRows(null);
    setError('');
    api<any>(endpoint).then(data => {
      if (!active) return;
      if (Array.isArray(data)) setRows(data);
      else if (Array.isArray(data.entries)) setRows(data.entries);
      else if (Array.isArray(data.projects)) setRows(data.projects);
      else if (Array.isArray(data.gates)) setRows(data.gates);
      else if (Array.isArray(data.risks)) setRows(data.risks);
      else if (Array.isArray(data.deliverables)) setRows(data.deliverables);
      else if (data && typeof data === 'object') setRows(Object.entries(data).map(([key, value]) => value && typeof value === 'object' ? { gate_id: key, ...value } : { id: key, value }));
      else setRows([]);
    }).catch(reason => { if (active) setError(String(reason)); });
    return () => { active = false; };
  }, [endpoint]);
  return (
    <div className="min-w-0">
      <h2 className="mb-3 text-lg font-bold text-navy">{title}</h2>
      {error && <div className="mb-2"><ErrorState message={error} /></div>}
      {!rows && !error ? <LoadingState /> : rows?.length === 0 ? <EmptyState>No data.</EmptyState> : <Card className="min-w-0 overflow-hidden p-0"><div className="max-w-full overflow-x-auto"><table className="w-full min-w-[700px] text-xs"><thead><tr className="border-b border-slate-200 text-left text-[10px] uppercase tracking-wide text-slate-400">{columns.map(column => <th key={column.key} className="px-3 py-2">{column.label}</th>)}</tr></thead><tbody>{rows?.map(row => <tr key={row.id || row.gate_id || JSON.stringify(row)} className={cn('border-b border-slate-100', onRow && 'cursor-pointer hover:bg-slate-50')} onClick={() => onRow?.(row)}>{columns.map(column => <td key={column.key} className="max-w-64 truncate px-3 py-2" title={String(row[column.key] ?? '')}>{String(row[column.key] ?? '—')}</td>)}</tr>)}</tbody></table></div></Card>}
    </div>
  );
}
