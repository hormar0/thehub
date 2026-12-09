import React from 'react';
import { useHub } from '../../store/HubContext';
import type { Initiative, Milestone } from '../../types';
import { RagDot } from '../ui';
import {
  cn,
  formatDate,
  milestoneStatus,
  parseISODate,
  toISODate,
  RAG_META,
} from '../../utils';

const DAY_MS = 86400000;

function buildWindow() {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth() - 2, 1);
  const end = new Date(now.getFullYear(), now.getMonth() + 4, 0);
  const totalDays = Math.round((end.getTime() - start.getTime()) / DAY_MS) + 1;
  const months: Array<{ label: string; days: number }> = [];
  const cursor = new Date(start);
  while (cursor <= end) {
    const y = cursor.getFullYear();
    const m = cursor.getMonth();
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    months.push({
      label: cursor.toLocaleDateString('en-US', { month: 'short', year: '2-digit' }),
      days: daysInMonth,
    });
    cursor.setMonth(m + 1);
    cursor.setDate(1);
  }
  return { start, end, totalDays, months };
}

const DIAMOND_COLOR: Record<string, string> = {
  done: '#10B981',
  overdue: '#EF4444',
  at_risk: '#F59E0B',
  upcoming: '#C5A059',
};

function MilestoneDiamond({ m, start, totalDays }: { m: Milestone; start: Date; totalDays: number }) {
  const status = milestoneStatus(m);
  const due = parseISODate(m.dueDate);
  const clamped = new Date(Math.min(Math.max(due.getTime(), start.getTime()), start.getTime() + totalDays * DAY_MS));
  const left = ((clamped.getTime() - start.getTime()) / DAY_MS / totalDays) * 100;
  return (
    <div className="group absolute top-1/2 z-10 -translate-y-1/2" style={{ left: `calc(${left}% )` }}>
      <div
        className={cn('rotate-45 border border-white shadow-sm', m.isGate ? 'h-3 w-3' : 'h-2 w-2')}
        style={{ backgroundColor: DIAMOND_COLOR[status], marginLeft: m.isGate ? -6 : -4 }}
      />
      <div className="pointer-events-none absolute bottom-full left-1/2 z-30 mb-2 hidden w-56 -translate-x-1/2 rounded-lg border border-line bg-navy p-2.5 text-white shadow-hover group-hover:block">
        <div className="flex items-center gap-1.5 text-xs font-bold">
          {m.isGate && <span className="text-champagne">◆</span>}
          {m.title}
        </div>
        <div className="tabular mt-1 text-[11px] text-slate-300">{formatDate(m.dueDate)} · {m.owner}</div>
        <div className="mt-1">
          <span
            className="rounded-full px-1.5 py-0.5 text-[10px] font-bold uppercase"
            style={{ backgroundColor: `${DIAMOND_COLOR[status]}33`, color: DIAMOND_COLOR[status] }}
          >
            {status.replace('_', ' ')}
          </span>
        </div>
      </div>
    </div>
  );
}

function TimelineRow({ initiative, start, totalDays, todayLeft }: { initiative: Initiative; start: Date; totalDays: number; todayLeft: number }) {
  const { dispatch } = useHub();
  const s = parseISODate(initiative.startDate);
  const t = parseISODate(initiative.targetDate);
  const barStart = new Date(Math.max(s.getTime(), start.getTime()));
  const barEnd = new Date(Math.min(t.getTime(), start.getTime() + totalDays * DAY_MS));
  const left = ((barStart.getTime() - start.getTime()) / DAY_MS / totalDays) * 100;
  const width = Math.max(1.5, ((barEnd.getTime() - barStart.getTime()) / DAY_MS / totalDays) * 100);
  const barColor = RAG_META[initiative.status].dot;

  return (
    <div className="flex border-b border-line last:border-0 hover:bg-slate-50/60">
      <div
        onClick={() => dispatch({ type: 'select', id: initiative.id })}
        className="sticky left-0 z-20 flex w-[260px] shrink-0 cursor-pointer items-center gap-2 border-r border-line bg-card px-4 py-3"
      >
        <RagDot status={initiative.status} size={8} />
        <div className="min-w-0">
          <div className="truncate text-[13px] font-semibold text-navy">{initiative.name}</div>
          <div className="tabular text-[10px] font-bold text-slate-400">{initiative.code}</div>
        </div>
      </div>
      <div
        className="relative h-[52px] flex-1 cursor-pointer"
        onClick={() => dispatch({ type: 'select', id: initiative.id })}
      >
        <div className="absolute inset-y-0 border-l border-dashed border-slate-200" style={{ left: `${todayLeft}%` }} />
        <div
          className="absolute top-1/2 h-3.5 -translate-y-1/2 rounded-full opacity-90"
          style={{ left: `${left}%`, width: `${width}%`, backgroundColor: `${barColor}55`, border: `1px solid ${barColor}` }}
        />
        {initiative.milestones.map((m) => (
          <MilestoneDiamond key={m.id} m={m} start={start} totalDays={totalDays} />
        ))}
      </div>
    </div>
  );
}

export default function TimelineView() {
  const { filtered } = useHub();
  const { start, totalDays, months } = React.useMemo(buildWindow, []);
  const today = new Date();
  const todayClamped = new Date(
    Math.min(Math.max(today.getTime(), start.getTime()), start.getTime() + totalDays * DAY_MS),
  );
  const todayLeft = ((todayClamped.getTime() - start.getTime()) / DAY_MS / totalDays) * 100;

  return (
    <div className="mt-4 overflow-hidden rounded-xl border border-line bg-card shadow-card">
      <div className="overflow-x-auto">
        <div className="min-w-[900px]">
          <div className="flex border-b border-line bg-slate-50/60">
            <div className="sticky left-0 z-20 w-[260px] shrink-0 border-r border-line bg-slate-50/60 px-4 py-2.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Initiative
            </div>
            <div className="flex flex-1">
              {months.map((m, idx) => (
                <div
                  key={idx}
                  className="border-l border-line px-2 py-2.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 first:border-l-0"
                  style={{ width: `${(m.days / totalDays) * 100}%` }}
                >
                  {m.label}
                </div>
              ))}
            </div>
          </div>
          <div className="relative">
            {filtered.map((i) => (
              <TimelineRow key={i.id} initiative={i} start={start} totalDays={totalDays} todayLeft={todayLeft} />
            ))}
            {filtered.length === 0 && (
              <div className="px-6 py-14 text-center text-sm font-medium text-slate-400">
                No initiatives match the current filters
              </div>
            )}
          </div>
          <div className="flex items-center gap-4 border-t border-line bg-slate-50/60 px-4 py-2 text-[11px] font-medium text-slate-500">
            <span className="font-bold uppercase tracking-wider text-slate-400">Legend</span>
            <span className="flex items-center gap-1.5"><span className="inline-block h-2 w-2 rotate-45 bg-[#C5A059]" /> Upcoming gate</span>
            <span className="flex items-center gap-1.5"><span className="inline-block h-2 w-2 rotate-45 bg-[#10B981]" /> Completed</span>
            <span className="flex items-center gap-1.5"><span className="inline-block h-2 w-2 rotate-45 bg-[#EF4444]" /> Overdue</span>
            <span className="flex items-center gap-1.5"><span className="inline-block h-2 w-2 rotate-45 bg-[#F59E0B]" /> Due ≤ 7 days</span>
            <span className="ml-auto flex items-center gap-1.5">
              <span className="inline-block h-3 w-px border-l border-dashed border-rose-400" /> Today ({toISODate(today)})
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
