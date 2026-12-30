import { useEffect, useRef, useState } from 'react';
import { cn } from '../../utils';

export const RAG_BAR: Record<string, string> = { on_track: '#10B981', completed: '#64748B', verified: '#059669', at_risk: '#F59E0B', unverified: '#F59E0B', delayed: '#EF4444', blocked: '#EF4444' };

export function KanbanBoard({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('flex max-w-full gap-3 overflow-x-auto pb-2 snap-x snap-mandatory', className)}>{children}</div>;
}

export function KanbanColumn({ title, accent, count, wip, onDropCard, onAdd, children, sub, collapsed, onToggleCollapse }: {
  title: string;
  accent?: string;
  count: number;
  wip?: number | null;
  onDropCard?: (cardId: string) => void;
  onAdd?: () => void;
  children: React.ReactNode;
  sub?: string;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}) {
  const [over, setOver] = useState(false);
  const overLimit = wip != null && wip > 0 && count > wip;
  if (collapsed) return <button type="button" aria-label={`Expand ${title}`} className="glass-panel flex w-10 shrink-0 cursor-pointer flex-col items-center rounded-2xl py-3" onClick={onToggleCollapse} title={title}><span className="text-[10px] font-bold text-navy" style={{ writingMode: 'vertical-rl' }}>{title}</span><span className="mt-2 rounded-full bg-slate-200 px-1.5 py-0.5 text-[9px] font-bold">{count}</span></button>;
  return (
    <div className={cn('glass-panel flex w-64 shrink-0 snap-start flex-col rounded-2xl transition', over && 'border-blue-400 border-dashed bg-blue-50/70')} onDragOver={event => { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; setOver(true); }} onDragLeave={() => setOver(false)} onDrop={event => { event.preventDefault(); setOver(false); const id = event.dataTransfer.getData('text/plain'); if (id) onDropCard?.(id); }}>
      <div className="rounded-t-2xl border-b border-white/60 px-3 py-2" style={accent ? { borderTop: `3px solid ${accent}` } : {}}>
        <div className="flex items-center gap-1.5"><span className="truncate text-xs font-bold text-navy">{title}</span><span className={cn('rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular', overLimit ? 'bg-amber-100 text-amber-800' : 'bg-slate-200/70 text-slate-500')}>{count}{wip ? `/${wip}` : ''}</span><span className="flex-1" />{onAdd && <button type="button" aria-label={`Add to ${title}`} onClick={onAdd} className="rounded px-1 text-[11px] font-bold text-slate-400 hover:bg-white/60">+</button>}{onToggleCollapse && <button type="button" aria-label={`Collapse ${title}`} onClick={onToggleCollapse} className="rounded px-1 text-[11px] text-slate-400 hover:bg-white/60">–</button>}</div>
        {sub && <div className="text-[10px] text-slate-400">{sub}</div>}
      </div>
      <div className="flex-1 space-y-2 p-2">{children}{count === 0 && <div className="rounded-lg border border-dashed border-slate-300 py-4 text-center text-[10px] text-slate-400">Drop here</div>}</div>
    </div>
  );
}

export function KanbanCard({ cardId, rag, title, sub, meta, onMoveTargets, onMove, onClick }: {
  cardId: string;
  rag?: string;
  title: string;
  sub?: string;
  meta?: React.ReactNode;
  onMoveTargets?: string[];
  onMove?: (column: string) => void;
  onClick?: () => void;
}) {
  const [drag, setDrag] = useState(false);
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!menu) return;
    const pointer = (event: MouseEvent) => { if (menuRef.current && !menuRef.current.contains(event.target as Node)) setMenu(false); };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { setMenu(false); menuButtonRef.current?.focus(); } };
    document.addEventListener('mousedown', pointer);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', pointer); document.removeEventListener('keydown', key); };
  }, [menu]);
  return (
    <div draggable onDragStart={event => { event.dataTransfer.setData('text/plain', cardId); event.dataTransfer.effectAllowed = 'move'; setDrag(true); }} onDragEnd={() => setDrag(false)} onClick={onClick} onKeyDown={event => { if (onClick && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); onClick(); } }} role={onClick ? 'button' : undefined} tabIndex={onClick ? 0 : undefined} className={cn('glass-panel cursor-grab rounded-xl p-2.5 transition hover:shadow-md active:cursor-grabbing', drag && 'opacity-40')}>
      <div className="flex items-start gap-1.5"><span className="mt-1 h-8 w-[3px] shrink-0 rounded-full" style={{ background: (rag && RAG_BAR[rag]) || '#2563EB' }} /><div className="min-w-0 flex-1"><div className="truncate text-xs font-bold text-navy" title={title}>{title}</div>{sub && <div className="truncate text-[10px] text-slate-400">{sub}</div>}{meta && <div className="mt-1">{meta}</div>}</div>
        {onMoveTargets && onMove && <div className="relative" ref={menuRef}><button ref={menuButtonRef} type="button" onClick={event => { event.stopPropagation(); setMenu(current => !current); }} className="rounded px-1 text-[10px] font-bold text-slate-400 hover:bg-white/70" aria-label={`Move ${title}`} aria-haspopup="menu" aria-expanded={menu}>→</button>{menu && <div role="menu" className="glass-menu absolute right-0 z-30 mt-1 w-44 p-1">{onMoveTargets.map(target => <button type="button" role="menuitem" key={target} onClick={event => { event.stopPropagation(); setMenu(false); onMove(target); }} className="menu-item block w-full rounded-full px-3 py-1.5 text-left text-[11px]">{target}</button>)}</div>}</div>}
      </div>
    </div>
  );
}

export function SetupFlowStepper({ steps, active, onJump }: { steps: Array<{ label: string; count?: string | number; done?: boolean }>; active: number; onJump?: (index: number) => void }) {
  return (
    <div className="glass-panel flex flex-wrap items-center gap-1 rounded-2xl px-3 py-2">{steps.map((step, index) => {
      const content = <><span className={cn('flex h-4 w-4 items-center justify-center rounded-full text-[9px]', index === active ? 'bg-white/25' : 'bg-slate-200')}>{step.done ? '✓' : index + 1}</span>{step.label}{step.count != null && <span className="tabular opacity-80">({step.count})</span>}</>;
      const className = cn('flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-bold transition', index === active ? 'bg-navy text-white shadow' : step.done ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100' : 'text-slate-500 hover:bg-white/70');
      return <div key={step.label} className="flex items-center gap-1">{onJump ? <button type="button" aria-current={index === active ? 'step' : undefined} onClick={() => onJump(index)} className={className}>{content}</button> : <div aria-current={index === active ? 'step' : undefined} className={className}>{content}</div>}{index < steps.length - 1 && <span aria-hidden="true" className="text-slate-300">→</span>}</div>;
    })}</div>
  );
}

export function LineageRibbon({ chain }: { chain: Array<{ label: string; missing?: boolean }> }) {
  return (
    <div className="glass-panel flex flex-wrap items-center gap-1 rounded-2xl px-3 py-2 text-[11px]">{chain.map((node, index) => <div key={node.label} className="flex items-center gap-1"><span className={cn('rounded-full border px-2.5 py-1 font-semibold', node.missing ? 'border-dashed border-amber-400 bg-amber-50 text-amber-700' : 'border-white/70 bg-white/60 text-navy')}>{node.label}</span>{index < chain.length - 1 && <svg aria-hidden="true" width="14" height="8" viewBox="0 0 14 8"><path d="M0 4h11M8 1l3 3-3 3" stroke="#94a3b8" fill="none" strokeWidth="1.5" /></svg>}</div>)}</div>
  );
}
