import { useState } from 'react';
import { Diamond, Plus, Trash2, X } from 'lucide-react';
import { useHub } from '../store/HubContext';
import type { Initiative, Milestone, Priority, RagStatus } from '../types';
import { Field, inputCls } from './ui';
import { cn, daysFromNow, uid } from '../utils';

interface MilestoneDraft {
  title: string;
  dueDate: string;
  isGate: boolean;
}

export default function NewInitiativeModal() {
  const { state, dispatch, owners, portfolios } = useHub();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [portfolio, setPortfolio] = useState(portfolios[0] ?? 'Core Transformation');
  const [workstream, setWorkstream] = useState('');
  const [owner, setOwner] = useState(owners[0] ?? 'Ava Reynolds');
  const [sponsor, setSponsor] = useState('');
  const [priority, setPriority] = useState<Priority>('high');
  const [status, setStatus] = useState<RagStatus>('on_track');
  const [startDate, setStartDate] = useState(daysFromNow(0));
  const [targetDate, setTargetDate] = useState(daysFromNow(60));
  const [milestones, setMilestones] = useState<MilestoneDraft[]>([
    { title: '', dueDate: daysFromNow(30), isGate: true },
  ]);

  if (!state.modalOpen) return null;

  const nextCode = (() => {
    const max = state.initiatives.reduce((acc, i) => {
      const n = parseInt(i.code.replace(/\D/g, ''), 10);
      return Number.isNaN(n) ? acc : Math.max(acc, n);
    }, 100);
    return `HUB-${max + 1}`;
  })();

  const submit = () => {
    if (!name.trim()) return;
    const id = uid('init');
    const builtMilestones: Milestone[] = milestones
      .filter((m) => m.title.trim())
      .map((m) => ({
        id: uid('m'),
        title: m.title.trim(),
        dueDate: m.dueDate || daysFromNow(30),
        completed: false,
        isGate: m.isGate,
        owner,
      }));
    const initiative: Initiative = {
      id,
      code: nextCode,
      name: name.trim(),
      description: description.trim(),
      portfolio,
      workstream: workstream.trim() || 'General',
      owner,
      sponsor: sponsor.trim() || '—',
      priority,
      status,
      stage: 'planning',
      startDate,
      targetDate,
      budgetStatus: 'On budget · $0 allocated',
      milestones: builtMilestones,
      updates: [
        {
          id: uid('u'),
          author: owner,
          timestamp: new Date().toISOString(),
          status,
          note: 'Initiative created in The Hub.',
        },
      ],
    };
    dispatch({ type: 'addInitiative', initiative });
    dispatch({ type: 'closeModal' });
    dispatch({ type: 'select', id });
  };

  const updateDraft = (idx: number, patch: Partial<MilestoneDraft>) => {
    setMilestones((ms) => ms.map((m, i) => (i === idx ? { ...m, ...patch } : m)));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-navy/40 backdrop-blur-[1px]" onClick={() => dispatch({ type: 'closeModal' })} />
      <div className="relative flex max-h-[90vh] w-[680px] max-w-full flex-col overflow-hidden rounded-2xl border border-line bg-card shadow-hover">
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <div>
            <h2 className="text-base font-bold text-navy">New Initiative</h2>
            <p className="text-xs text-slate-400">Will be created as <span className="tabular font-bold text-champagne">{nextCode}</span></p>
          </div>
          <button
            onClick={() => dispatch({ type: 'closeModal' })}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-navy"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
          <Field label="Initiative Name *">
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Vendor Master Data Cleanup"
              className={inputCls}
            />
          </Field>
          <Field label="Description">
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              placeholder="One-line summary of the initiative…"
              className={cn(inputCls, 'resize-none')}
            />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Portfolio">
              <select value={portfolio} onChange={(e) => setPortfolio(e.target.value)} className={inputCls}>
                {portfolios.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </Field>
            <Field label="Workstream / Category">
              <input value={workstream} onChange={(e) => setWorkstream(e.target.value)} placeholder="e.g. Data & AI" className={inputCls} />
            </Field>
            <Field label="Owner">
              <select value={owner} onChange={(e) => setOwner(e.target.value)} className={inputCls}>
                {owners.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            </Field>
            <Field label="Executive Sponsor">
              <input value={sponsor} onChange={(e) => setSponsor(e.target.value)} placeholder="e.g. Jane Doe · CFO" className={inputCls} />
            </Field>
            <Field label="Priority">
              <select value={priority} onChange={(e) => setPriority(e.target.value as Priority)} className={inputCls}>
                {(['critical', 'high', 'medium', 'low'] as Priority[]).map((p) => (
                  <option key={p} value={p}>
                    {p[0].toUpperCase() + p.slice(1)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Initial RAG Status">
              <select value={status} onChange={(e) => setStatus(e.target.value as RagStatus)} className={inputCls}>
                {(['on_track', 'at_risk', 'off_track'] as RagStatus[]).map((s) => (
                  <option key={s} value={s}>
                    {s === 'on_track' ? 'On Track' : s === 'at_risk' ? 'At Risk' : 'Off Track'}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Start Date">
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={cn(inputCls, 'tabular')} />
            </Field>
            <Field label="Target End Date">
              <input type="date" value={targetDate} onChange={(e) => setTargetDate(e.target.value)} className={cn(inputCls, 'tabular')} />
            </Field>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Initial Milestones (1–5)</span>
              <button
                onClick={() => setMilestones((ms) => (ms.length < 5 ? [...ms, { title: '', dueDate: daysFromNow(45), isGate: false }] : ms))}
                disabled={milestones.length >= 5}
                className="inline-flex items-center gap-1 rounded-lg border border-line px-2 py-1 text-[11px] font-semibold text-navy hover:bg-slate-50 disabled:opacity-40"
              >
                <Plus size={12} strokeWidth={2.5} /> Add milestone
              </button>
            </div>
            <div className="space-y-2">
              {milestones.map((m, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <button
                    onClick={() => updateDraft(idx, { isGate: !m.isGate })}
                    title="Stage gate"
                    className={cn(
                      'shrink-0 rounded-lg border p-2 transition-colors',
                      m.isGate ? 'border-champagne bg-champagne/15 text-champagne' : 'border-line text-slate-300 hover:text-champagne',
                    )}
                  >
                    <Diamond size={13} fill={m.isGate ? 'currentColor' : 'none'} strokeWidth={1.5} />
                  </button>
                  <input
                    value={m.title}
                    onChange={(e) => updateDraft(idx, { title: e.target.value })}
                    placeholder={`Milestone ${idx + 1} title…`}
                    className={cn(inputCls, 'py-1.5 text-xs')}
                  />
                  <input
                    type="date"
                    value={m.dueDate}
                    onChange={(e) => updateDraft(idx, { dueDate: e.target.value })}
                    className={cn(inputCls, 'tabular w-[136px] shrink-0 py-1.5 text-xs')}
                  />
                  <button
                    onClick={() => setMilestones((ms) => ms.filter((_, i) => i !== idx))}
                    className="shrink-0 rounded-lg p-2 text-slate-300 hover:bg-[#FEE2E2] hover:text-[#991B1B]"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-line bg-slate-50/60 px-6 py-3.5">
          <button
            onClick={() => dispatch({ type: 'closeModal' })}
            className="rounded-lg border border-line bg-white px-4 py-2 text-[13px] font-semibold text-slate-600 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            onClick={submit}
            disabled={!name.trim()}
            className="rounded-lg bg-navy px-4 py-2 text-[13px] font-semibold text-white shadow-card transition-all hover:bg-navy-deep hover:shadow-hover disabled:opacity-40"
          >
            Create Initiative
          </button>
        </div>
      </div>
    </div>
  );
}
