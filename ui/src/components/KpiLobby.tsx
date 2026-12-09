import React from 'react';
import { CircleCheckBig, Hexagon, Target, TriangleAlert } from 'lucide-react';
import { useHub } from '../store/HubContext';
import type { RagStatus } from '../types';
import { Card } from './ui';
import { RAG_META, cn } from '../utils';

interface KpiDef {
  key: RagStatus | 'all';
  label: string;
  icon: React.ElementType;
  accent: string;
  value: string;
  sub: string;
}

export default function KpiLobby() {
  const { state, dispatch, lobbyCounts } = useHub();
  const active = state.filters.kpi;

  const defs: KpiDef[] = [
    {
      key: 'all',
      label: 'Total Initiatives',
      icon: Hexagon,
      accent: '#08162E',
      value: String(lobbyCounts.total),
      sub: `${lobbyCounts.overallPct}% milestones complete`,
    },
    {
      key: 'on_track',
      label: 'On Track',
      icon: CircleCheckBig,
      accent: RAG_META.on_track.dot,
      value: String(lobbyCounts.byStatus.on_track),
      sub: `${lobbyCounts.total === 0 ? 0 : Math.round((lobbyCounts.byStatus.on_track / lobbyCounts.total) * 100)}% of portfolio`,
    },
    {
      key: 'at_risk',
      label: 'At Risk',
      icon: TriangleAlert,
      accent: RAG_META.at_risk.dot,
      value: String(lobbyCounts.byStatus.at_risk),
      sub: `${lobbyCounts.slipping14} milestones due within 14 days`,
    },
    {
      key: 'off_track',
      label: 'Off Track / Overdue',
      icon: Target,
      accent: RAG_META.off_track.dot,
      value: String(lobbyCounts.byStatus.off_track),
      sub: `${lobbyCounts.overdueGates} overdue stage gates`,
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {defs.map((kpi) => {
        const isActive = active === kpi.key;
        const isAll = kpi.key === 'all';
        return (
          <Card
            key={kpi.key}
            onClick={() => dispatch({ type: 'toggleKpi', status: kpi.key })}
            className={cn('relative p-4 transition-all', isActive && 'border-transparent')}
          >
            {isActive && (
              <span
                className="pointer-events-none absolute inset-0 rounded-xl"
                style={{ boxShadow: `0 0 0 2px ${kpi.accent}` }}
              />
            )}
            <div
              className={cn('absolute inset-y-0 left-0 w-1 rounded-l-xl')}
              style={{ backgroundColor: kpi.accent }}
            />
            <div className="flex items-start justify-between pl-2">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{kpi.label}</div>
                <div className="tabular mt-1 text-[28px] font-extrabold leading-none text-navy">{kpi.value}</div>
                <div className="tabular mt-1.5 text-xs font-medium text-slate-500">{kpi.sub}</div>
              </div>
              <div
                className="flex h-9 w-9 items-center justify-center rounded-lg"
                style={{ backgroundColor: `${kpi.accent}14`, color: kpi.accent }}
              >
                <kpi.icon size={18} />
              </div>
            </div>
            {isActive && !isAll && (
              <span className="absolute right-3 top-3 rounded-full bg-navy px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
                Filtered
              </span>
            )}
            {isActive && isAll && (
              <span className="absolute right-3 top-3 rounded-full bg-navy px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
                Showing all
              </span>
            )}
          </Card>
        );
      })}
    </div>
  );
}
