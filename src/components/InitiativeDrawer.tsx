import React, { useState } from 'react';
import { Check, Diamond, Plus, Send, Trash2, X } from 'lucide-react';
import { useHub } from '../store/HubContext';
import type { Milestone, RagStatus } from '../types';
import { Avatar, MilestoneStatusBadge, PriorityPill, RagPill, RagPopover, StageSelect, inputCls } from './ui';
import {
  cn,
  daysFromNow,
  diffDaysFromToday,
  formatDate,
  formatTimestamp,
  initiativeProgress,
  milestoneStatus,
  CURRENT_USER,
  RAG_META,
  uid,
} from '../utils';

function MetaItem({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{label}</div>
      <div className="mt-0.5 truncate text-[13px] font-semibold text-navy" title={typeof children === 'string' ? children : undefined}>
        {children}
      </div>
    </div>
  );
}

function MilestoneRow({ initiativeId, milestone }: { initiativeId: string; milestone: Milestone }) {
  const { dispatch } = useHub();
  const status = milestoneStatus(milestone);
  const diff = diffDaysFromToday(milestone.dueDate);
  return (
    <div className="group flex items-center gap-3 border-b border-line px-4 py-2.5 last:border-0 hover:bg-slate-50/60">
      <button
        onClick={() => dispatch({ type: 'toggleMilestone', initId: initiativeId, milestoneId: milestone.id })}
        className={cn(
          'flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors',
          milestone.completed
            ? 'border-[#10B981] bg-[#10B981] text-white'
            : 'border-slate-300 bg-white text-transparent hover:border-champagne',
        )}
        title={milestone.completed ? 'Mark as not done' : 'Mark as done'}
      >
        <Check size={12} strokeWidth={3.5} />
      </button>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          {milestone.isGate && <Diamond size={11} className="shrink-0 text-champagne" fill="currentColor" strokeWidth={0} />}
          <span
            className={cn(
              'truncate text-[13px] font-medium',
              milestone.completed ? 'text-slate-400 line-through' : 'text-navy',
            )}
          >
            {milestone.title}
          </span>
        </div>
        <div className="tabular mt-0.5 text-[11px] text-slate-400">
          {formatDate(milestone.dueDate)}
          {diff < 0 && !milestone.completed && <span className="ml-1 font-semibold text-[#991B1B]">({-diff}d overdue)</span>}
          {diff >= 0 && diff <= 7 && !milestone.completed && <span className="ml-1 font-semibold text-[#92400E]">(in {diff}d)</span>}
        </div>
      </div>
      <MilestoneStatusBadge status={status} />
      <button
        onClick={() => dispatch({ type: 'deleteMilestone', initId: initiativeId, milestoneId: milestone.id })}
        className="rounded p-1 text-slate-300 opacity-0 transition-opacity hover:bg-[#FEE2E2] hover:text-[#991B1B] group-hover:opacity-100"
        title="Delete milestone"
      >
        <Trash2 size={14} />
      </button>
    </div>
  );
}

export default function InitiativeDrawer() {
  const { dispatch, selected } = useHub();
  const [ragOpen, setRagOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDate, setNewDate] = useState(daysFromNow(7));
  const [newGate, setNewGate] = useState(false);
  const [note, setNote] = useState('');
  const [noteStatus, setNoteStatus] = useState<RagStatus>('on_track');

  if (!selected) return null;
  const progress = initiativeProgress(selected);
  const sortedMilestones = [...selected.milestones].sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  const addMilestone = () => {
    const title = newTitle.trim();
    if (!title || !newDate) return;
    dispatch({
      type: 'addMilestone',
      initId: selected.id,
      milestone: { title, dueDate: newDate, completed: false, isGate: newGate, owner: CURRENT_USER },
    });
    setNewTitle('');
  };

  const postUpdate = () => {
    const text = note.trim();
    if (!text) return;
    dispatch({
      type: 'setStatus',
      id: selected.id,
      status: noteStatus,
    });
    dispatch({
      type: 'postUpdate',
      initId: selected.id,
      update: {
        id: uid('u'),
        author: CURRENT_USER,
        timestamp: new Date().toISOString(),
        status: noteStatus,
        note: text,
      },
    });
    setNote('');
  };

  return (
    <div className="fixed inset-0 z-50">
      <div
        onClick={() => dispatch({ type: 'select', id: null })}
        className="absolute inset-0 bg-navy/30 backdrop-blur-[1px] lg:bg-transparent"
      />
      <aside className="absolute right-0 top-0 flex h-full w-[540px] max-w-full flex-col bg-card shadow-drawer">
        <div className="flex items-start gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0 flex-1">
            <div className="tabular text-[11px] font-bold uppercase tracking-wider text-champagne">{selected.code}</div>
            <input
              value={selected.name}
              onChange={(e) => dispatch({ type: 'setTitle', id: selected.id, title: e.target.value })}
              className="mt-0.5 w-full rounded-md border border-transparent bg-transparent px-1 py-0.5 text-lg font-bold text-navy outline-none transition-colors hover:border-line focus:border-champagne focus:ring-2 focus:ring-champagne/30"
            />
            <div className="mt-1 flex items-center gap-2">
              <div className="relative" onClick={(e) => e.stopPropagation()}>
                <button onClick={() => setRagOpen((o) => !o)} className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-champagne/60">
                  <RagPill status={selected.status} />
                </button>
                {ragOpen && (
                  <RagPopover
                    current={selected.status}
                    onSelect={(s) => dispatch({ type: 'setStatus', id: selected.id, status: s })}
                    onClose={() => setRagOpen(false)}
                  />
                )}
              </div>
              <StageSelect
                value={selected.stage}
                onChange={(v) => dispatch({ type: 'setStage', id: selected.id, stage: v })}
              />
            </div>
          </div>
          <button
            onClick={() => dispatch({ type: 'select', id: null })}
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-navy"
            title="Close"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">
          <div className="px-5 pt-4">
            <div className="rounded-xl border border-line bg-slate-50/50 p-4">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Summary</span>
                <span className="tabular text-xs font-bold text-navy">{progress}% complete</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                <div className="h-full rounded-full bg-navy transition-all" style={{ width: `${progress}%` }} />
              </div>
              <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3">
                <MetaItem label="Owner">
                  <span className="flex items-center gap-1.5">
                    <Avatar name={selected.owner} size={20} />
                    {selected.owner}
                  </span>
                </MetaItem>
                <MetaItem label="Executive Sponsor">{selected.sponsor}</MetaItem>
                <MetaItem label="Workstream">{selected.workstream}</MetaItem>
                <MetaItem label="Priority">
                  <PriorityPill priority={selected.priority} />
                </MetaItem>
                <MetaItem label="Portfolio">{selected.portfolio}</MetaItem>
                <MetaItem label="Budget / Effort">{selected.budgetStatus}</MetaItem>
                <MetaItem label="Start Date">{formatDate(selected.startDate)}</MetaItem>
                <MetaItem label="Target Date">{formatDate(selected.targetDate)}</MetaItem>
              </div>
            </div>
          </div>

          <div className="px-5 pt-5">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-bold text-navy">Milestones</h3>
              <span className="tabular text-xs font-semibold text-slate-400">
                {selected.milestones.filter((m) => m.completed).length}/{selected.milestones.length} done
              </span>
            </div>
            <div className="overflow-hidden rounded-xl border border-line bg-card">
              {sortedMilestones.map((m) => (
                <MilestoneRow key={m.id} initiativeId={selected.id} milestone={m} />
              ))}
              {sortedMilestones.length === 0 && (
                <div className="px-4 py-6 text-center text-xs italic text-slate-400">No milestones yet</div>
              )}
              <div className="flex items-center gap-2 border-t border-line bg-slate-50/60 px-3 py-2.5">
                <input
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && addMilestone()}
                  placeholder="+ Add milestone title…"
                  className={cn(inputCls, 'py-1.5 text-xs')}
                />
                <input
                  type="date"
                  value={newDate}
                  onChange={(e) => setNewDate(e.target.value)}
                  className={cn(inputCls, 'tabular w-[132px] shrink-0 py-1.5 text-xs')}
                />
                <button
                  onClick={() => setNewGate((g) => !g)}
                  title="Stage gate"
                  className={cn(
                    'shrink-0 rounded-lg border p-1.5 transition-colors',
                    newGate ? 'border-champagne bg-champagne/15 text-champagne' : 'border-line text-slate-400 hover:text-champagne',
                  )}
                >
                  <Diamond size={14} fill={newGate ? 'currentColor' : 'none'} strokeWidth={1.5} />
                </button>
                <button
                  onClick={addMilestone}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-navy px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-navy-deep"
                >
                  <Plus size={13} strokeWidth={2.5} /> Add
                </button>
              </div>
            </div>
          </div>

          <div className="px-5 py-5">
            <h3 className="mb-2 text-sm font-bold text-navy">Post a status update</h3>
            <div className="rounded-xl border border-line bg-card p-3">
              <div className="flex items-center gap-2">
                <select
                  value={noteStatus}
                  onChange={(e) => setNoteStatus(e.target.value as RagStatus)}
                  className={cn(inputCls, 'w-auto py-1.5 text-xs font-semibold')}
                  style={{ color: RAG_META[noteStatus].text, backgroundColor: RAG_META[noteStatus].bg, borderColor: 'transparent' }}
                >
                  {(['on_track', 'at_risk', 'off_track', 'completed'] as RagStatus[]).map((s) => (
                    <option key={s} value={s}>
                      {RAG_META[s].label}
                    </option>
                  ))}
                </select>
                <button
                  onClick={postUpdate}
                  disabled={!note.trim()}
                  className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white transition-opacity hover:bg-navy-deep disabled:opacity-40"
                >
                  <Send size={12} /> Post Update
                </button>
              </div>
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={3}
                placeholder="Executive summary note…"
                className={cn(inputCls, 'mt-2 resize-none text-xs')}
              />
            </div>

            <h3 className="mb-2 mt-5 text-sm font-bold text-navy">Activity</h3>
            <div className="space-y-3">
              {selected.updates.length === 0 && (
                <div className="text-xs italic text-slate-400">No updates yet</div>
              )}
              {selected.updates.map((u) => (
                <div key={u.id} className="flex gap-2.5">
                  <Avatar name={u.author} size={24} />
                  <div className="min-w-0 flex-1 rounded-xl border border-line bg-card px-3 py-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-navy">{u.author}</span>
                      <RagPill status={u.status} />
                      <span className="tabular ml-auto text-[10px] font-medium text-slate-400">{formatTimestamp(u.timestamp)}</span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">{u.note}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
