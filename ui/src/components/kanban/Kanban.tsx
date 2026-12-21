import { useState } from 'react';
import { cn } from '../../utils';

export const RAG_BAR: Record<string, string> = { on_track: '#10B981', completed: '#0EA5E9', at_risk: '#F59E0B', delayed: '#EF4444', unverified: '#F59E0B' };

export function KanbanBoard({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('flex gap-3 overflow-x-auto pb-2 snap-x snap-mandatory', className)}>{children}</div>;
}

export function KanbanColumn({ title, accent, count, wip, onDrop, children, sub }: {
  title: string; accent?: string; count: number; wip?: number | null; onDrop?: (e: React.DragEvent) => void; children: React.ReactNode; sub?: string;
}) {
  const [over, setOver] = useState(false);
  const overLimit = wip != null && wip > 0 && count > wip;
  return (
    <div className={cn('flex w-64 shrink-0 snap-start flex-col rounded-xl border bg-slate-50/60', over && 'border-blue-400 border-dashed bg-blue-50')}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { setOver(false); onDrop?.(e); }}>
      <div className="rounded-t-xl border-b border-slate-200 bg-white px-3 py-2" style={accent ? { borderTop: `3px solid ${accent}` } : undefined}>
        <div className="flex items-center gap-1.5">
          <span className="truncate text-xs font-bold text-navy">{title}</span>
          <span className={cn('rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular', overLimit ? 'bg-rose-100 text-rose-700' : 'bg-slate-100 text-slate-500')}>{count}{wip ? `/${wip}` : ''}</span>
        </div>
        {sub && <div className="text-[10px] text-slate-400">{sub}</div>}
      </div>
      <div className="flex-1 space-y-2 p-2">{children}{count === 0 && <div className="rounded-lg border border-dashed border-slate-300 py-4 text-center text-[10px] text-slate-400">Drop here</div>}</div>
    </div>
  );
}

export function KanbanCard({ rag, title, sub, meta, draggable = true, onMove, onClick, accent }: {
  rag?: string; title: string; sub?: string; meta?: React.ReactNode; draggable?: boolean; onMove?: () => void; onClick?: () => void; accent?: string;
}) {
  const [drag, setDrag] = useState(false);
  const [menu, setMenu] = useState(false);
  return (
    <div draggable={draggable} onDragStart={(e) => { e.dataTransfer.setData('text/plain', title); setDrag(true); }} onDragEnd={() => setDrag(false)}
      onClick={onClick}
      className={cn('cursor-pointer rounded-lg border border-slate-200 bg-white p-2.5 shadow-sm transition hover:shadow-md', drag && 'opacity-50')}>
      <div className="flex items-start gap-1.5">
        <span className="mt-1 h-8 w-1 shrink-0 rounded-full" style={{ background: (rag && RAG_BAR[rag]) || accent || '#0a6ed1' }} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs font-bold text-navy" title={title}>{title}</div>
          {sub && <div className="truncate text-[10px] text-slate-400">{sub}</div>}
          {meta && <div className="mt-1">{meta}</div>}
        </div>
        {onMove && (
          <div className="relative">
            <button onClick={(e) => { e.stopPropagation(); setMenu(!menu); }} className="rounded px-1 text-[10px] font-bold text-slate-400 hover:bg-slate-100" aria-label="Move">→</button>
            {menu && <div className="absolute right-0 z-20 mt-1 rounded-lg border border-slate-200 bg-white py-1 shadow-lg">{typeof onMove === 'function' ? null : onMove}</div>}
          </div>
        )}
      </div>
    </div>
  );
}
