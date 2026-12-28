import type { Initiative, Milestone, MilestoneStatus, Priority, RagStatus, RiskStatus, Stage } from './types';

const DAY_MS = 86400000;

export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export function uid(prefix = 'id'): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

export function daysFromNow(n: number): string {
  const d = new Date(Date.now() + n * DAY_MS);
  return toISODate(d);
}

export function toISODate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseISODate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function todayMidnight(): Date {
  const t = new Date();
  return new Date(t.getFullYear(), t.getMonth(), t.getDate());
}

export function diffDaysFromToday(iso: string): number {
  return Math.round((parseISODate(iso).getTime() - todayMidnight().getTime()) / DAY_MS);
}

export function milestoneStatus(m: Milestone): MilestoneStatus {
  if (m.completed) return 'done';
  const diff = diffDaysFromToday(m.dueDate);
  if (diff < 0) return 'overdue';
  if (diff <= 7) return 'at_risk';
  return 'upcoming';
}

export function initiativeProgress(i: Initiative): number {
  if (i.milestones.length === 0) return 0;
  const done = i.milestones.filter((m) => m.completed).length;
  return Math.round((done / i.milestones.length) * 100);
}

export function nextMilestone(i: Initiative): Milestone | null {
  const pending = i.milestones
    .filter((m) => !m.completed)
    .sort((a, b) => parseISODate(a.dueDate).getTime() - parseISODate(b.dueDate).getTime());
  return pending[0] ?? null;
}

export function formatDate(iso: string): string {
  const d = parseISODate(iso);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export const RAG_META: Record<RagStatus, { label: string; text: string; bg: string; dot: string; ring: string }> = {
  on_track: { label: 'On Track', text: '#065F46', bg: '#D1FAE5', dot: '#10B981', ring: 'ring-[#10B981]/40' },
  at_risk: { label: 'At Risk', text: '#92400E', bg: '#FEF3C7', dot: '#F59E0B', ring: 'ring-[#F59E0B]/40' },
  off_track: { label: 'Off Track', text: '#991B1B', bg: '#FEE2E2', dot: '#EF4444', ring: 'ring-[#EF4444]/40' },
  completed: { label: 'Completed', text: '#1E40AF', bg: '#DBEAFE', dot: '#3B82F6', ring: 'ring-[#3B82F6]/40' },
};

export const RAG_ORDER: RagStatus[] = ['on_track', 'at_risk', 'off_track', 'completed'];

export const PRIORITY_META: Record<Priority, { label: string; text: string; bg: string; bar: string }> = {
  critical: { label: 'Critical', text: '#991B1B', bg: '#FEE2E2', bar: '#EF4444' },
  high: { label: 'High', text: '#92400E', bg: '#FEF3C7', bar: '#F59E0B' },
  medium: { label: 'Medium', text: '#1E40AF', bg: '#DBEAFE', bar: '#3B82F6' },
  low: { label: 'Low', text: '#334155', bg: '#F1F5F9', bar: '#94A3B8' },
};

export const PRIORITY_ORDER: Priority[] = ['critical', 'high', 'medium', 'low'];

export const STAGE_META: Record<Stage, { label: string }> = {
  planning: { label: 'Planning' },
  in_execution: { label: 'In Execution' },
  gate_review: { label: 'Gate Review' },
  completed: { label: 'Completed' },
};

export const STAGE_ORDER: Stage[] = ['planning', 'in_execution', 'gate_review', 'completed'];

export const RISK_STATUS_META: Record<RiskStatus, { label: string; text: string; bg: string; dot: string }> = {
  open: { label: 'Open', text: '#991B1B', bg: '#FEE2E2', dot: '#EF4444' },
  mitigating: { label: 'Mitigating', text: '#92400E', bg: '#FEF3C7', dot: '#F59E0B' },
  accepted: { label: 'Accepted', text: '#1E40AF', bg: '#DBEAFE', dot: '#3B82F6' },
  closed: { label: 'Closed', text: '#065F46', bg: '#D1FAE5', dot: '#10B981' },
};

export const RISK_STATUS_ORDER: RiskStatus[] = ['open', 'mitigating', 'accepted', 'closed'];

export function weekStartISO(iso: string): string {
  const d = parseISODate(iso);
  const day = (d.getDay() + 6) % 7; // Monday = 0
  const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - day);
  return toISODate(monday);
}

export const MILESTONE_STATUS_META: Record<MilestoneStatus, { label: string; text: string; bg: string }> = {
  done: { label: 'Done', text: '#1E40AF', bg: '#DBEAFE' },
  upcoming: { label: 'Upcoming', text: '#334155', bg: '#F1F5F9' },
  at_risk: { label: 'At Risk', text: '#92400E', bg: '#FEF3C7' },
  overdue: { label: 'Overdue', text: '#991B1B', bg: '#FEE2E2' },
};

const AVATAR_COLORS = ['#08162E', '#C5A059', '#0F766E', '#7C3AED', '#B45309', '#1D4ED8', '#9F1239'];

export function initials(name: string): string {
  return name
    .split(' ')
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

export function avatarColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

export const CURRENT_USER = '';  // resolved at runtime from /api/me
