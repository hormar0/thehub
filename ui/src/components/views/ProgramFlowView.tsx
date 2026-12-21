import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { inputCls } from '../ui';
import { cn } from '../../utils';
import { Modal, ConfirmDialog, useToast } from '../Dialog';
import { KanbanBoard, KanbanColumn, KanbanCard } from '../kanban/Kanban';

export default function ProgramFlowView() {
  const toast = useToast();
  const [mode, setMode] = useState<'phases' | 'deliverables'>('phases');
  const [d, setD] = useState<any>(null);
  const [f, setF] = useState({ program_id: '', q: '', rag: '', strict: '0' });
  const [evidence, setEvidence] = useState<{ id: string; col: string } | null>(null);
  const [evLink, setEvLink] = useState('');
  const [conflict, setConflict] = useState<any | null>(null);
  const load = () => {
    const p = new URLSearchParams({ mode, ...Object.fromEntries(Object.entries(f).filter(([, v]) => v).map(([k, v]) => [k === 'strict' ? 'strict_governance' : k, v])) });
    api<any>('/kanban/program-flow?' + p.toString()).then(setD).catch(() => {});
  };
  useEffect(load, [mode, JSON.stringify(f)]);
  if (!d) return <div className="text-sm text-slate-400">Loading…</div>;
  const cols = mode === 'phases' ? (d.phases || []).map((p: any) => p.name || p.id) : d.deliverable_columns;
  const cards = d.cards || [];
  const move = async (card: any, col: string) => {
    try {
      await api('/kanban/move-card', 'POST', { entity_type: mode === 'phases' ? 'project' : 'deliverable', id: card.id, target_column: col });
      toast.push('success', `Moved ${card.id} → ${col}`); load();
    } catch (e: any) {
      try { const j = JSON.parse(String(e).replace(/^Error: /, '')); if (j.needs_evidence) { setEvidence({ id: card.id, col }); return; } } catch {}
      toast.push('error', String(e).replace(/^Error: /, ''));
    }
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-bold text-navy">Program flow</h2>
        <div className="flex rounded-lg border border-slate-200 text-[11px] font-semibold">
          <button onClick={() => setMode('phases')} className={cn('px-3 py-1.5 rounded-l-lg', mode === 'phases' && 'bg-navy text-white')}>Phase Flow</button>
          <button onClick={() => setMode('deliverables')} className={cn('px-3 py-1.5 rounded-r-lg', mode === 'deliverables' && 'bg-navy text-white')}>Deliverable Flow</button>
        </div>
        <select value={f.program_id} onChange={e => setF({ ...f, program_id: e.target.value })} className={cn(inputCls, 'w-auto py-1 text-xs')}><option value="">All Programs</option>{d.filter_options.programs.map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        <input value={f.q} onChange={e => setF({ ...f, q: e.target.value })} placeholder="Search…" className={cn(inputCls, 'w-40 py-1 text-xs')} />
        <select value={f.rag} onChange={e => setF({ ...f, rag: e.target.value })} className={cn(inputCls, 'w-auto py-1 text-xs')}><option value="">All RAG</option>{['on_track', 'at_risk', 'delayed', 'completed'].map(r => <option key={r}>{r}</option>)}</select>
        <label className="flex items-center gap-1 text-[11px] font-semibold text-slate-600"><input type="checkbox" checked={f.strict === '1'} onChange={e => setF({ ...f, strict: e.target.checked ? '1' : '0' })} /> Strict</label>
      </div>
      <KanbanBoard>
        {cols.map((col: string) => {
          const colCards = cards.filter((c: any) => c.column_id === col);
          return (
            <div key={col} className="flex items-start gap-1">
              <KanbanColumn title={col} count={colCards.length} wip={mode === 'deliverables' ? d.wip_limit : null}
                onDrop={(e) => { e.preventDefault(); }}>
                {colCards.map((c: any) => (
                  <div key={c.id} onDragStart={(e) => e.dataTransfer.setData('text/plain', c.id)} draggable>
                    <KanbanCard rag={c.calculated_rag} title={`${c.id} · ${c.title}`} sub={c.owner || ''}
                      meta={<div className="flex flex-wrap gap-1">{c.is_generic_owner && <span className="rounded bg-amber-100 px-1 text-[9px] font-bold text-amber-700">Generic owner</span>}{c.is_unverified && <span className="rounded bg-amber-100 px-1 text-[9px] font-bold text-amber-700">Unverified</span>}{c.target_date && <span className="text-[9px] tabular text-slate-400">{c.target_date}</span>}</div>}
                      onMove={() => null} />
                    <div className="mt-0.5 flex flex-wrap gap-1 pl-2">{cols.filter((x: string) => x !== col).slice(0, 4).map((cc: string) => <button key={cc} onClick={() => move(c, cc)} className="rounded border border-slate-200 bg-white px-1 py-0.5 text-[9px] font-semibold text-slate-500 hover:border-blue-400">{cc}</button>)}</div>
                  </div>
                ))}
              </KanbanColumn>
              {mode === 'phases' && d.gates?.length > 0 && col === cols[Math.floor(cols.length / 2)] && (
                <div className="flex flex-col items-center justify-center gap-1 pt-3">
                  {(d.gates || []).map((g: any) => (
                    <div key={g.id} title={`${g.name} ${g.scheduled_date} (${g.status})`} className="flex h-7 w-7 rotate-45 items-center justify-center rounded-sm border bg-white shadow-sm" style={{ borderColor: g.status === 'passed' ? '#10B981' : g.status === 'hold' ? '#EF4444' : '#F59E0B' }}>
                      <span className="-rotate-45 text-[9px] font-bold text-slate-500">◆</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </KanbanBoard>
      {evidence && (
        <Modal title="Evidence required" subtitle={`Moving ${evidence.id} to "${evidence.col}" — link evidence to complete, or move as Unverified.`} onClose={() => setEvidence(null)}
          footer={<>
            <button onClick={() => setEvidence(null)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">Cancel</button>
            <button onClick={async () => { await api('/kanban/move-card', 'POST', { entity_type: 'deliverable', id: evidence.id, target_column: evidence.col, confirm_unverified: true }); setEvidence(null); toast.push('success', 'Moved as Unverified'); load(); }} className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-white">Move as Unverified</button>
            <button onClick={async () => { await api('/kanban/move-card', 'POST', { entity_type: 'deliverable', id: evidence.id, target_column: evidence.col, evidence_link: evLink }); setEvidence(null); toast.push('success', 'Completed with evidence ✓'); load(); }} disabled={!evLink} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40">Save evidence & complete</button>
          </>}>
          <input autoFocus value={evLink} onChange={e => setEvLink(e.target.value)} placeholder="https://… evidence link" className={inputCls + ' w-full py-1.5 text-xs'} />
        </Modal>
      )}
      {conflict && <ConfirmDialog title="Move project?" message={`${conflict.project_id}: ${conflict.current_program_name} → ${conflict.target}?`} onCancel={() => setConflict(null)} onConfirm={() => setConflict(null)} />}
    </div>
  );
}
