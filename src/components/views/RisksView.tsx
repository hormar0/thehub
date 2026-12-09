import { useState } from 'react';
import { Plus, ShieldAlert, Trash2 } from 'lucide-react';
import { useHub } from '../../store/HubContext';
import type { Risk, RiskStatus } from '../../types';
import { Avatar, Card, PriorityPill } from '../ui';
import {
  cn,
  diffDaysFromToday,
  formatDate,
  RISK_STATUS_META,
  RISK_STATUS_ORDER,
} from '../../utils';

function RiskCard({ risk }: { risk: Risk }) {
  const { dispatch, initiativeById } = useHub();
  const initiative = initiativeById(risk.initiativeId);
  const reviewDiff = diffDaysFromToday(risk.reviewDate);

  return (
    <div
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData('text/plain', risk.id);
        e.dataTransfer.effectAllowed = 'move';
      }}
      className="group cursor-grab rounded-xl border border-line bg-card p-3 shadow-card transition-shadow hover:shadow-hover active:cursor-grabbing"
    >
      <div className="flex items-center justify-between gap-2">
        <PriorityPill priority={risk.severity} />
        <button
          onClick={() => dispatch({ type: 'deleteRisk', id: risk.id })}
          className="rounded p-1 text-slate-300 opacity-0 transition-opacity hover:bg-[#FEE2E2] hover:text-[#991B1B] group-hover:opacity-100"
          title="Delete risk"
        >
          <Trash2 size={13} />
        </button>
      </div>
      <div className="mt-2 text-[13px] font-semibold leading-snug text-navy">{risk.title}</div>
      <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-slate-500">{risk.description}</p>
      {initiative && (
        <button
          onClick={() => dispatch({ type: 'select', id: initiative.id })}
          className="tabular mt-2 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-500 hover:bg-navy hover:text-white"
          title={`Open ${initiative.name}`}
        >
          {initiative.code} · {initiative.name}
        </button>
      )}
      {risk.mitigation && (
        <div className="mt-2 rounded-lg border border-line bg-slate-50 px-2 py-1.5 text-[11px] text-slate-600">
          <span className="font-bold text-slate-400">Mitigation: </span>
          <span className="line-clamp-2">{risk.mitigation}</span>
        </div>
      )}
      <div className="mt-2.5 flex items-center gap-1.5">
        <Avatar name={risk.owner} size={20} />
        <span className="truncate text-[11px] font-medium text-slate-500">{risk.owner}</span>
        <span
          className={cn(
            'tabular ml-auto shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold',
            reviewDiff < 0 ? 'bg-[#FEE2E2] text-[#991B1B]' : reviewDiff <= 7 ? 'bg-[#FEF3C7] text-[#92400E]' : 'bg-slate-100 text-slate-500',
          )}
        >
          Review {formatDate(risk.reviewDate)}
        </span>
      </div>
    </div>
  );
}

export default function RisksView() {
  const { state, dispatch } = useHub();
  const [dragOver, setDragOver] = useState<RiskStatus | null>(null);

  const openCount = state.risks.filter((r) => r.status === 'open').length;
  const criticalOpen = state.risks.filter((r) => r.status === 'open' && r.severity === 'critical').length;

  return (
    <div className="mt-5">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div>
          <h1 className="text-lg font-bold text-navy">Risk Board</h1>
          <p className="text-xs text-slate-400">
            {state.risks.length} risks · {openCount} open ({criticalOpen} critical) — drag cards between columns to update status
          </p>
        </div>
        <button
          onClick={() => dispatch({ type: 'openRiskModal' })}
          className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-navy px-3.5 py-2 text-[13px] font-semibold text-white shadow-card transition-all hover:bg-navy-deep hover:shadow-hover"
        >
          <Plus size={15} strokeWidth={2.5} /> Add Risk
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
        {RISK_STATUS_ORDER.map((status) => {
          const meta = RISK_STATUS_META[status];
          const items = state.risks.filter((r) => r.status === status);
          return (
            <div
              key={status}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(status);
              }}
              onDragLeave={() => setDragOver((d) => (d === status ? null : d))}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(null);
                const id = e.dataTransfer.getData('text/plain');
                if (id) dispatch({ type: 'setRiskStatus', id, status });
              }}
              className={cn(
                'flex min-h-[200px] flex-col rounded-xl border bg-slate-50/60 p-2.5 transition-colors',
                dragOver === status ? 'border-champagne bg-champagne/5' : 'border-line',
              )}
            >
              <div className="flex items-center gap-2 px-1.5 pb-2.5 pt-1">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: meta.dot }} />
                <span className="text-xs font-bold uppercase tracking-wide text-navy">{meta.label}</span>
                <span className="tabular ml-auto rounded-full bg-navy px-1.5 py-0.5 text-[10px] font-bold text-white">
                  {items.length}
                </span>
              </div>
              <div className="flex flex-col gap-2.5">
                {items.map((r) => (
                  <RiskCard key={r.id} risk={r} />
                ))}
                {items.length === 0 && (
                  <div className="rounded-lg border border-dashed border-line px-3 py-6 text-center text-xs italic text-slate-400">
                    No risks here
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <Card className="mt-4 flex items-center gap-3 p-4">
        <ShieldAlert size={18} className="shrink-0 text-champagne" />
        <p className="text-xs leading-relaxed text-slate-500">
          Risks linked to an initiative show its code — click it to open that initiative in the detail drawer. Cards can be
          dragged between <span className="font-semibold">Open → Mitigating → Accepted → Closed</span>.
        </p>
      </Card>
    </div>
  );
}
