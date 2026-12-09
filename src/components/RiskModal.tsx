import { useState } from 'react';
import { X } from 'lucide-react';
import { useHub } from '../store/HubContext';
import type { Priority, Risk, RiskStatus } from '../types';
import { Field, inputCls } from './ui';
import { cn, daysFromNow, uid } from '../utils';

export default function RiskModal() {
  const { state, dispatch } = useHub();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [initiativeId, setInitiativeId] = useState<string>('none');
  const [severity, setSeverity] = useState<Priority>('high');
  const [status, setStatus] = useState<RiskStatus>('open');
  const [owner, setOwner] = useState(state.initiatives[0]?.owner ?? 'Ava Reynolds');
  const [mitigation, setMitigation] = useState('');
  const [reviewDate, setReviewDate] = useState(daysFromNow(7));

  if (!state.riskModalOpen) return null;

  const submit = () => {
    if (!title.trim()) return;
    const risk: Risk = {
      id: uid('risk'),
      title: title.trim(),
      description: description.trim(),
      initiativeId: initiativeId === 'none' ? null : initiativeId,
      severity,
      status,
      owner,
      mitigation: mitigation.trim(),
      identifiedDate: daysFromNow(0),
      reviewDate: reviewDate || daysFromNow(7),
    };
    dispatch({ type: 'addRisk', risk });
    dispatch({ type: 'closeRiskModal' });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-navy/40 backdrop-blur-[1px]" onClick={() => dispatch({ type: 'closeRiskModal' })} />
      <div className="relative flex max-h-[90vh] w-[560px] max-w-full flex-col overflow-hidden rounded-2xl border border-line bg-card shadow-hover">
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <h2 className="text-base font-bold text-navy">Add Risk</h2>
          <button
            onClick={() => dispatch({ type: 'closeRiskModal' })}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-navy"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
          <Field label="Risk Title *">
            <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Key vendor resource attrition" className={inputCls} />
          </Field>
          <Field label="Description">
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} placeholder="What could go wrong and what is the impact?" className={cn(inputCls, 'resize-none')} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Linked Initiative">
              <select value={initiativeId} onChange={(e) => setInitiativeId(e.target.value)} className={inputCls}>
                <option value="none">— None —</option>
                {state.initiatives.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.code} · {i.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Owner">
              <select
                value={owner}
                onChange={(e) => setOwner(e.target.value)}
                className={inputCls}
              >
                {Array.from(new Set(state.initiatives.map((i) => i.owner))).map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            </Field>
            <Field label="Severity">
              <select value={severity} onChange={(e) => setSeverity(e.target.value as Priority)} className={inputCls}>
                {(['critical', 'high', 'medium', 'low'] as Priority[]).map((p) => (
                  <option key={p} value={p}>
                    {p[0].toUpperCase() + p.slice(1)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Status">
              <select value={status} onChange={(e) => setStatus(e.target.value as RiskStatus)} className={inputCls}>
                {(['open', 'mitigating', 'accepted', 'closed'] as RiskStatus[]).map((s) => (
                  <option key={s} value={s}>
                    {s[0].toUpperCase() + s.slice(1)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Review Date">
              <input type="date" value={reviewDate} onChange={(e) => setReviewDate(e.target.value)} className={cn(inputCls, 'tabular')} />
            </Field>
          </div>
          <Field label="Mitigation Plan">
            <textarea value={mitigation} onChange={(e) => setMitigation(e.target.value)} rows={2} placeholder="How will this risk be mitigated or accepted?" className={cn(inputCls, 'resize-none')} />
          </Field>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-line bg-slate-50/60 px-6 py-3.5">
          <button
            onClick={() => dispatch({ type: 'closeRiskModal' })}
            className="rounded-lg border border-line bg-white px-4 py-2 text-[13px] font-semibold text-slate-600 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            onClick={submit}
            disabled={!title.trim()}
            className="rounded-lg bg-navy px-4 py-2 text-[13px] font-semibold text-white shadow-card transition-all hover:bg-navy-deep hover:shadow-hover disabled:opacity-40"
          >
            Add Risk
          </button>
        </div>
      </div>
    </div>
  );
}
