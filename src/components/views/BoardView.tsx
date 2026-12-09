import React, { useState } from 'react';
import { useHub } from '../../store/HubContext';
import type { Initiative, Stage } from '../../types';
import { Avatar, PriorityPill, ProgressBar, RagDot } from '../ui';
import { cn, diffDaysFromToday, formatDate, initiativeProgress, nextMilestone, STAGE_META, STAGE_ORDER } from '../../utils';

function BoardCard({ initiative }: { initiative: Initiative }) {
  const { dispatch } = useHub();
  const next = nextMilestone(initiative);
  const progress = initiativeProgress(initiative);
  const nextDiff = next ? diffDaysFromToday(next.dueDate) : null;

  return (
    <div
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData('text/plain', initiative.id);
        e.dataTransfer.effectAllowed = 'move';
      }}
      onClick={() => dispatch({ type: 'select', id: initiative.id })}
      className="cursor-grab rounded-xl border border-line bg-card p-3 shadow-card transition-shadow hover:shadow-hover active:cursor-grabbing"
    >
      <div className="flex items-center justify-between gap-2">
        <PriorityPill priority={initiative.priority} />
        <RagDot status={initiative.status} size={8} />
      </div>
      <div className="mt-2 text-[13px] font-semibold leading-snug text-navy">{initiative.name}</div>
      <div className="tabular mt-0.5 text-[10px] font-bold text-slate-400">{initiative.code}</div>
      {next && (
        <div
          className={cn(
            'mt-2 rounded-lg border px-2 py-1.5 text-[11px]',
            nextDiff !== null && nextDiff < 0
              ? 'border-[#FEE2E2] bg-[#FEE2E2]/40 text-[#991B1B]'
              : nextDiff !== null && nextDiff <= 7
                ? 'border-[#FEF3C7] bg-[#FEF3C7]/40 text-[#92400E]'
                : 'border-line bg-slate-50 text-slate-600',
          )}
        >
          <span className="font-semibold">{next.isGate ? '◆ ' : ''}Next:</span>{' '}
          <span className="line-clamp-1 inline">{next.title}</span>
          <span className="tabular ml-1 font-bold">· {formatDate(next.dueDate)}</span>
        </div>
      )}
      <div className="tabular mt-2.5 text-[11px] font-semibold text-slate-500">{progress}%</div>
      <ProgressBar value={progress} className="mt-1" />
      <div className="mt-2.5 flex items-center gap-1.5">
        <Avatar name={initiative.owner} size={22} />
        <span className="truncate text-[11px] font-medium text-slate-500">{initiative.owner}</span>
      </div>
    </div>
  );
}

export default function BoardView() {
  const { dispatch, filtered } = useHub();
  const [dragOver, setDragOver] = useState<Stage | null>(null);

  const handleDrop = (stage: Stage) => (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(null);
    const id = e.dataTransfer.getData('text/plain');
    if (id) dispatch({ type: 'setStage', id, stage });
  };

  return (
    <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
      {STAGE_ORDER.map((stage) => {
        const items = filtered.filter((i) => i.stage === stage);
        return (
          <div
            key={stage}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(stage);
            }}
            onDragLeave={() => setDragOver((d) => (d === stage ? null : d))}
            onDrop={handleDrop(stage)}
            className={cn(
              'flex min-h-[200px] flex-col rounded-xl border bg-slate-50/60 p-2.5 transition-colors',
              dragOver === stage ? 'border-champagne bg-champagne/5' : 'border-line',
            )}
          >
            <div className="flex items-center gap-2 px-1.5 pb-2.5 pt-1">
              <span className="h-2 w-2 rounded-full bg-navy" />
              <span className="text-xs font-bold uppercase tracking-wide text-navy">{STAGE_META[stage].label}</span>
              <span className="tabular ml-auto rounded-full bg-navy px-1.5 py-0.5 text-[10px] font-bold text-white">
                {items.length}
              </span>
            </div>
            <div className="flex flex-col gap-2.5">
              {items.map((i) => (
                <BoardCard key={i.id} initiative={i} />
              ))}
              {items.length === 0 && (
                <div className="rounded-lg border border-dashed border-line px-3 py-6 text-center text-xs italic text-slate-400">
                  Drop initiatives here
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
