import React from 'react';
import { cn } from '../utils';

export function Card({ children, className, onClick, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div {...props} onClick={onClick} className={cn('rounded-2xl border border-line bg-card shadow-card', onClick && 'cursor-pointer transition-shadow hover:shadow-hover', className)}>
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

export const inputCls = 'w-full rounded-xl border border-line bg-white px-3 py-2 text-sm text-slate-800 outline-none transition-colors placeholder:text-slate-400';

export function LoadingState({ label = 'Loading…' }: { label?: string }) {
  return <div role="status" className="flex items-center justify-center gap-2 p-6 text-sm text-slate-500"><span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-blue-600" />{label}</div>;
}

export function EmptyState({ children }: { children: React.ReactNode }) {
  return <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">{children}</div>;
}

export function ErrorState({ message }: { message: string }) {
  return <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">{message}</div>;
}
