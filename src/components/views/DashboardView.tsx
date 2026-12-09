import { Diamond } from 'lucide-react';
import { useHub } from '../../store/HubContext';
import type { Initiative } from '../../types';
import { Card, RagDot } from '../ui';
import {
  cn,
  diffDaysFromToday,
  formatDate,
  milestoneStatus,
  parseISODate,
  PRIORITY_META,
  PRIORITY_ORDER,
  RAG_META,
  RAG_ORDER,
} from '../../utils';

const RAG_COLORS: Record<string, string> = {
  on_track: '#10B981',
  at_risk: '#F59E0B',
  off_track: '#EF4444',
  completed: '#3B82F6',
};

function DonutChart({ counts, total }: { counts: Record<string, number>; total: number }) {
  const R = 56;
  const C = 2 * Math.PI * R;
  let offset = 0;
  return (
    <div className="flex items-center gap-5">
      <svg width="150" height="150" viewBox="0 0 150 150" className="-rotate-90">
        <circle cx="75" cy="75" r={R} fill="none" stroke="#F1F5F9" strokeWidth="18" />
        {RAG_ORDER.map((status) => {
          const value = counts[status];
          if (value === 0) return null;
          const frac = total === 0 ? 0 : value / total;
          const el = (
            <circle
              key={status}
              cx="75"
              cy="75"
              r={R}
              fill="none"
              stroke={RAG_COLORS[status]}
              strokeWidth="18"
              strokeDasharray={`${frac * C} ${C}`}
              strokeDashoffset={-offset * C}
            />
          );
          offset += frac;
          return el;
        })}
        <g className="rotate-90" style={{ transformOrigin: '75px 75px' }}>
          <text x="75" y="72" textAnchor="middle" className="tabular" fontSize="26" fontWeight={800} fill="#08162E">
            {total}
          </text>
          <text x="75" y="90" textAnchor="middle" fontSize="10" fontWeight={600} fill="#94A3B8">
            INITIATIVES
          </text>
        </g>
      </svg>
      <div className="space-y-2">
        {RAG_ORDER.map((status) => {
          const value = counts[status];
          const pct = total === 0 ? 0 : Math.round((value / total) * 100);
          return (
            <div key={status} className="flex items-center gap-2 text-xs">
              <RagDot status={status} size={8} />
              <span className="w-20 font-semibold text-slate-600">{RAG_META[status].label}</span>
              <span className="tabular font-bold text-navy">{value}</span>
              <span className="tabular text-slate-400">({pct}%)</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function MilestonesByMonth({ initiatives }: { initiatives: Initiative[] }) {
  const now = new Date();
  const months: Array<{ label: string; counts: Record<string, number> }> = [];
  for (let k = -1; k <= 4; k++) {
    const d = new Date(now.getFullYear(), now.getMonth() + k, 1);
    months.push({
      label: d.toLocaleDateString('en-US', { month: 'short' }),
      counts: { done: 0, upcoming: 0, overdue: 0 },
    });
  }
  const allMilestones = initiatives.flatMap((i) => i.milestones);
  for (const m of allMilestones) {
    const due = parseISODate(m.dueDate);
    const idx = Math.round((new Date(due.getFullYear(), due.getMonth(), 1).getTime() - new Date(now.getFullYear(), now.getMonth(), 1).getTime()) / (30.44 * 86400000));
    if (idx < -1 || idx > 4) continue;
    const bucket = months[idx + 1];
    const st = milestoneStatus(m);
    if (st === 'done') bucket.counts.done += 1;
    else if (st === 'overdue') bucket.counts.overdue += 1;
    else bucket.counts.upcoming += 1;
  }
  const max = Math.max(1, ...months.map((m) => m.counts.done + m.counts.upcoming + m.counts.overdue));
  return (
    <div>
      <div className="flex h-40 items-end gap-3">
        {months.map((m, idx) => {
          const total = m.counts.done + m.counts.upcoming + m.counts.overdue;
          const h = (total / max) * 100;
          return (
            <div key={idx} className="flex flex-1 flex-col items-center gap-1.5">
              <div className="tabular text-[10px] font-bold text-slate-400">{total}</div>
              <div
                className="flex w-full max-w-[44px] flex-col-reverse overflow-hidden rounded-md bg-slate-100"
                style={{ height: `${Math.max(h, 2)}%`, minHeight: 6 }}
              >
                {m.counts.upcoming > 0 && (
                  <div className="w-full bg-[#C5A059]" style={{ height: `${(m.counts.upcoming / Math.max(total, 1)) * 100}%` }} />
                )}
                {m.counts.done > 0 && (
                  <div className="w-full bg-[#10B981]" style={{ height: `${(m.counts.done / Math.max(total, 1)) * 100}%` }} />
                )}
                {m.counts.overdue > 0 && (
                  <div className="w-full bg-[#EF4444]" style={{ height: `${(m.counts.overdue / Math.max(total, 1)) * 100}%` }} />
                )}
              </div>
              <div className="text-[10px] font-semibold uppercase text-slate-400">{m.label}</div>
            </div>
          );
        })}
      </div>
      <div className="mt-3 flex gap-4 text-[11px] font-medium text-slate-500">
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-[#10B981]" /> Completed</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-[#C5A059]" /> Upcoming</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-[#EF4444]" /> Overdue</span>
      </div>
    </div>
  );
}

function WorkstreamLoad({ initiatives }: { initiatives: Initiative[] }) {
  const byWorkstream = new Map<string, Record<string, number>>();
  for (const i of initiatives) {
    if (!byWorkstream.has(i.workstream)) {
      byWorkstream.set(i.workstream, { critical: 0, high: 0, medium: 0, low: 0 });
    }
    byWorkstream.get(i.workstream)![i.priority] += 1;
  }
  const rows = Array.from(byWorkstream.entries()).sort((a, b) => {
    const ta = a[1].critical * 4 + a[1].high * 3 + a[1].medium * 2 + a[1].low;
    const tb = b[1].critical * 4 + b[1].high * 3 + b[1].medium * 2 + b[1].low;
    return tb - ta;
  });
  const max = Math.max(1, ...rows.map(([, c]) => c.critical + c.high + c.medium + c.low));
  return (
    <div className="space-y-3">
      {rows.map(([name, counts]) => {
        const total = counts.critical + counts.high + counts.medium + counts.low;
        return (
          <div key={name}>
            <div className="mb-1 flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-600">{name}</span>
              <span className="tabular font-bold text-navy">{total}</span>
            </div>
            <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
              {PRIORITY_ORDER.map((p) =>
                counts[p] > 0 ? (
                  <div
                    key={p}
                    className="h-full"
                    style={{ width: `${(counts[p] / max) * 100}%`, backgroundColor: PRIORITY_META[p].bar }}
                    title={`${PRIORITY_META[p].label}: ${counts[p]}`}
                  />
                ) : null,
              )}
            </div>
          </div>
        );
      })}
      <div className="flex flex-wrap gap-3 pt-1 text-[11px] font-medium text-slate-500">
        {PRIORITY_ORDER.map((p) => (
          <span key={p} className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: PRIORITY_META[p].bar }} />
            {PRIORITY_META[p].label}
          </span>
        ))}
      </div>
    </div>
  );
}

function UpcomingGates({ initiatives }: { initiatives: Initiative[] }) {
  const { dispatch } = useHub();
  const gates = initiatives
    .flatMap((i) =>
      i.milestones
        .filter((m) => m.isGate && !m.completed && diffDaysFromToday(m.dueDate) <= 30)
        .map((m) => ({ m, initiative: i })),
    )
    .sort((a, b) => a.m.dueDate.localeCompare(b.m.dueDate));

  if (gates.length === 0) {
    return <div className="py-6 text-center text-xs italic text-slate-400">No critical stage gates due in the next 30 days</div>;
  }
  return (
    <div className="divide-y divide-line">
      {gates.map(({ m, initiative }) => {
        const diff = diffDaysFromToday(m.dueDate);
        return (
          <button
            key={m.id}
            onClick={() => dispatch({ type: 'select', id: initiative.id })}
            className="flex w-full items-center gap-3 px-1 py-2.5 text-left transition-colors hover:bg-slate-50"
          >
            <Diamond size={14} className={cn('shrink-0', diff < 0 ? 'text-[#EF4444]' : 'text-champagne')} fill="currentColor" strokeWidth={0} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-semibold text-navy">{m.title}</div>
              <div className="truncate text-[11px] text-slate-500">
                {initiative.code} · {initiative.name} · {m.owner}
              </div>
            </div>
            <span
              className={cn(
                'tabular shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-bold',
                diff < 0 ? 'bg-[#FEE2E2] text-[#991B1B]' : diff <= 7 ? 'bg-[#FEF3C7] text-[#92400E]' : 'bg-slate-100 text-slate-600',
              )}
            >
              {formatDate(m.dueDate)}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export default function DashboardView() {
  const { state, lobbyCounts, filtered } = useHub();
  const counts = { on_track: 0, at_risk: 0, off_track: 0, completed: 0 };
  for (const i of state.initiatives) counts[i.status] += 1;

  const cardTitle = 'text-sm font-bold text-navy';
  const cardSub = 'mt-0.5 text-xs text-slate-400';

  return (
    <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Card className="p-5">
        <div className={cardTitle}>Portfolio Health Distribution</div>
        <div className={cardSub}>RAG status across all initiatives</div>
        <div className="mt-4">
          <DonutChart counts={counts} total={state.initiatives.length} />
        </div>
      </Card>
      <Card className="p-5">
        <div className={cardTitle}>Milestones by Month</div>
        <div className={cardSub}>Completed vs upcoming vs overdue, trailing + forward 6 months</div>
        <div className="mt-4">
          <MilestonesByMonth initiatives={filtered} />
        </div>
      </Card>
      <Card className="p-5">
        <div className={cardTitle}>Initiatives by Workstream & Priority</div>
        <div className={cardSub}>Workload concentration across the portfolio</div>
        <div className="mt-4">
          <WorkstreamLoad initiatives={filtered} />
        </div>
      </Card>
      <Card className="p-5">
        <div className={cardTitle}>Critical Upcoming Stage Gates</div>
        <div className={cardSub}>Stage gates due within the next 30 days · {lobbyCounts.overdueGates} overdue</div>
        <div className="mt-3">
          <UpcomingGates initiatives={filtered} />
        </div>
      </Card>
    </div>
  );
}
