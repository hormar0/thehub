import { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { useHub } from '../../store/HubContext';
import type { Initiative, RagStatus } from '../../types';
import { Avatar, PriorityPill, ProgressBar, RagPill, RagPopover } from '../ui';
import { cn, diffDaysFromToday, formatDate, initiativeProgress, nextMilestone } from '../../utils';

function Row({ initiative }: { initiative: Initiative }) {
  const { dispatch } = useHub();
  const [popover, setPopover] = useState(false);
  const progress = initiativeProgress(initiative);
  const next = nextMilestone(initiative);
  const nextDiff = next ? diffDaysFromToday(next.dueDate) : null;

  return (
    <tr
      onClick={() => dispatch({ type: 'select', id: initiative.id })}
      className="group cursor-pointer border-b border-line last:border-0 hover:bg-slate-50/80"
    >
      <td className="max-w-[320px] px-4 py-3">
        <div className="flex items-center gap-2.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate text-sm font-semibold text-navy">{initiative.name}</span>
              <span className="tabular shrink-0 text-[11px] font-bold text-slate-400">{initiative.code}</span>
            </div>
            <div className="mt-0.5 flex items-center gap-1.5">
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                {initiative.workstream}
              </span>
            </div>
          </div>
        </div>
      </td>
      <td className="px-3 py-3">
        <div className="relative inline-block" onClick={(e) => e.stopPropagation()}>
          <button onClick={() => setPopover((o) => !o)} className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-champagne/60">
            <RagPill status={initiative.status} />
          </button>
          {popover && (
            <RagPopover
              current={initiative.status}
              onSelect={(s: RagStatus) => dispatch({ type: 'setStatus', id: initiative.id, status: s })}
              onClose={() => setPopover(false)}
            />
          )}
        </div>
      </td>
      <td className="w-44 px-3 py-3">
        <div className="tabular text-xs font-semibold text-slate-600">
          {initiative.milestones.filter((m) => m.completed).length} / {initiative.milestones.length} · {progress}%
        </div>
        <ProgressBar value={progress} className="mt-1.5" />
      </td>
      <td className="px-3 py-3">
        {next ? (
          <div>
            <div className="max-w-[180px] truncate text-xs font-medium text-slate-700">{next.title}</div>
            <span
              className={cn(
                'tabular mt-1 inline-block rounded-md px-1.5 py-0.5 text-[11px] font-semibold',
                nextDiff !== null && nextDiff < 0
                  ? 'bg-[#FEE2E2] text-[#991B1B]'
                  : nextDiff !== null && nextDiff <= 7
                    ? 'bg-[#FEF3C7] text-[#92400E]'
                    : 'bg-slate-100 text-slate-600',
              )}
            >
              {formatDate(next.dueDate)}
            </span>
          </div>
        ) : (
          <span className="text-xs italic text-slate-400">All milestones complete</span>
        )}
      </td>
      <td className="px-3 py-3">
        <PriorityPill priority={initiative.priority} />
      </td>
      <td className="px-3 py-3">
        <div className="flex items-center gap-2">
          <Avatar name={initiative.owner} size={26} />
          <span className="whitespace-nowrap text-xs font-medium text-slate-600">{initiative.owner}</span>
        </div>
      </td>
      <td className="w-8 px-2 py-3 text-slate-300 transition-colors group-hover:text-navy">
        <ChevronRight size={16} />
      </td>
    </tr>
  );
}
export default function ListView() {

  const { filtered } = useHub();

  return (
    <div className="mt-4 overflow-hidden rounded-xl border border-line bg-card shadow-card">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[980px] border-collapse text-left">
          <thead>
            <tr className="border-b border-line bg-slate-50/60">
              {['Initiative', 'RAG Status', 'Milestone Progress', 'Next Milestone & Gate', 'Priority', 'Owner', ''].map(
                (h, idx) => (
                  <th
                    key={idx}
                    className="px-3 py-2.5 text-[11px] font-bold uppercase tracking-wider text-slate-400 first:pl-4"
                  >
                    {h}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {filtered.map((i) => (
              <Row key={i.id} initiative={i} />
            ))}
          </tbody>
        </table>
      </div>
      {filtered.length === 0 && (
        <div className="px-6 py-14 text-center">
          <div className="text-sm font-semibold text-slate-500">No initiatives match the current filters</div>
          <div className="mt-1 text-xs text-slate-400">Try clearing the lobby filter or adjusting search.</div>
        </div>
      )}
    </div>
  );
}
