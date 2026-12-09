import React, { useEffect, useRef, useState } from 'react';
import type { MilestoneStatus, Priority, RagStatus, Stage } from '../types';
import {
  MILESTONE_STATUS_META,
  PRIORITY_META,
  RAG_META,
  RAG_ORDER,
  avatarColor,
  cn,
  initials,
} from '../utils';

export function RagDot({ status, size = 8 }: { status: RagStatus; size?: number }) {
  return (
    <span
      className="inline-block shrink-0 rounded-full"
      style={{ width: size, height: size, backgroundColor: RAG_META[status].dot }}
    />
  );
}

export function RagPill({ status, className }: { status: RagStatus; className?: string }) {
  const meta = RAG_META[status];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap',
        className,
      )}
      style={{ color: meta.text, backgroundColor: meta.bg }}
    >
      <RagDot status={status} size={7} />
      {meta.label}
    </span>
  );
}

export function RagPopover({
  current,
  onSelect,
  onClose,
  align = 'left',
}: {
  current: RagStatus;
  onSelect: (s: RagStatus) => void;
  onClose: () => void;
  align?: 'left' | 'right';
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [onClose]);
  return (
    <div
      ref={ref}
      className={cn(
        'absolute z-40 mt-1 w-44 rounded-lg border border-line bg-card p-1 shadow-hover',
        align === 'right' ? 'right-0' : 'left-0',
      )}
    >
      {RAG_ORDER.map((s) => (
        <button
          key={s}
          onClick={() => {
            onSelect(s);
            onClose();
          }}
          className={cn(
            'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs font-medium hover:bg-slate-50',
            s === current ? 'bg-slate-50' : '',
          )}
        >
          <RagDot status={s} size={8} />
          <span style={{ color: RAG_META[s].text }}>{RAG_META[s].label}</span>
        </button>
      ))}
    </div>
  );
}

export function PriorityPill({ priority }: { priority: Priority }) {
  const meta = PRIORITY_META[priority];
  return (
    <span
      className="inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap"
      style={{ color: meta.text, backgroundColor: meta.bg }}
    >
      {meta.label}
    </span>
  );
}

export function MilestoneStatusBadge({ status }: { status: MilestoneStatus }) {
  const meta = MILESTONE_STATUS_META[status];
  return (
    <span
      className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap"
      style={{ color: meta.text, backgroundColor: meta.bg }}
    >
      {meta.label}
    </span>
  );
}

export function ProgressBar({ value, className }: { value: number; className?: string }) {
  return (
    <div className={cn('h-1.5 w-full overflow-hidden rounded-full bg-slate-100', className)}>
      <div
        className="h-full rounded-full bg-navy transition-all duration-300"
        style={{ width: `${Math.min(100, Math.max(0, value))}%` }}
      />
    </div>
  );
}

export function Avatar({ name, size = 28 }: { name: string; size?: number }) {
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full text-white"
      style={{
        width: size,
        height: size,
        backgroundColor: avatarColor(name),
        fontSize: size * 0.38,
        fontWeight: 600,
      }}
      title={name}
    >
      {initials(name)}
    </span>
  );
}

export function DueDateBadge({ iso, overdue, soon }: { iso: string; overdue?: boolean; soon?: boolean }) {
  const cls = overdue
    ? 'bg-[#FEE2E2] text-[#991B1B]'
    : soon
      ? 'bg-[#FEF3C7] text-[#92400E]'
      : 'bg-slate-100 text-slate-600';
  return (
    <span className={cn('tabular inline-flex items-center rounded-md px-1.5 py-0.5 text-xs font-medium', cls)}>
      {iso}
    </span>
  );
}

export function Card({ children, className, onClick }: { children: React.ReactNode; className?: string; onClick?: () => void }) {
  return (
    <div
      onClick={onClick}
      className={cn(
        'rounded-xl border border-line bg-card shadow-card',
        onClick ? 'cursor-pointer transition-shadow hover:shadow-hover' : '',
        className,
      )}
    >
      {children}
    </div>
  );
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</span>
      {children}
    </label>
  );
}

export const inputCls =
  'w-full rounded-lg border border-line bg-white px-3 py-2 text-sm text-slate-800 outline-none transition-colors focus:border-champagne focus:ring-2 focus:ring-champagne/30 placeholder:text-slate-400';

export function useFocusSearch(ref: React.RefObject<HTMLInputElement | null>) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        ref.current?.focus();
      }
    };
    const onFocus = () => ref.current?.focus();
    window.addEventListener('keydown', onKey);
    window.addEventListener('hub:focus-search', onFocus);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('hub:focus-search', onFocus);
    };
  }, [ref]);
}

export function usePopoverClose(open: boolean, onClose: () => void): React.RefObject<HTMLDivElement> {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open, onClose]);
  return ref;
}

export function StageSelect({
  value,
  onChange,
  className,
}: {
  value: Stage;
  onChange: (v: Stage) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = usePopoverClose(open, () => setOpen(false));
  const options: Array<[Stage, string]> = [
    ['planning', 'Planning'],
    ['in_execution', 'In Execution'],
    ['gate_review', 'Gate Review'],
    ['completed', 'Completed'],
  ];
  const label = options.find(([v]) => v === value)?.[1] ?? value;
  return (
    <div ref={ref} className={cn('relative', className)}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="rounded-lg border border-line bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
      >
        {label}
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-1 w-40 rounded-lg border border-line bg-card p-1 shadow-hover">
          {options.map(([v, l]) => (
            <button
              key={v}
              onClick={() => {
                onChange(v);
                setOpen(false);
              }}
              className={cn('block w-full rounded-md px-2 py-1.5 text-left text-xs hover:bg-slate-50', v === value ? 'bg-slate-50 font-semibold' : '')}
            >
              {l}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
