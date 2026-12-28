import { useEffect, useState } from 'react';
import { api, ApiError } from '../../lib/api';
import { inputCls } from '../ui';
import { cn } from '../../utils';
import { Modal, ConfirmDialog, useToast } from '../Dialog';
import { useHub } from '../../store/HubContext';
import { KanbanBoard, KanbanColumn, KanbanCard, SetupFlowStepper, LineageRibbon } from '../kanban/Kanban';
import CopyChartButton from '../CopyChartButton';
import { useRef } from 'react';
import { Diamond, ChevronDown, ChevronUp } from 'lucide-react';

const PHASE_COLS = (phases: any[]) => phases.map((p: any) => p.id);

export default function ProgramFlowView() {
  const toast = useToast();
  const { dispatch } = useHub();
  const [mode, setMode] = useState<'phases' | 'deliverables'>('phases');
  const [d, setD] = useState<any>(null);
  const [setup, setSetup] = useState<any>(null);
  const [f, setF] = useState({ program_id: '', q: '', rag: '', strict: '0' });
  const [evidence, setEvidence] = useState<{ id: string; col: string } | null>(null);
  const [evLink, setEvLink] = useState('');
  const [conflict, setConflict] = useState<any | null>(null);
  const [gatesOpen, setGatesOpen] = useState(true);
  const [gateModal, setGateModal] = useState<any | null>(null);
  const [selChain, setSelChain] = useState<Array<{ label: string; missing?: boolean }>>([]);
  const boardRef = useRef<SVGSVGElement>(null);
  const load = () => {
    const p = new URLSearchParams({ mode, ...Object.fromEntries(Object.entries(f).filter(([, v]) => v).map(([k, v]) => [k === 'strict' ? 'strict_governance' : k, v])) });
    api<any>('/kanban/program-flow?' + p.toString()).then(setD).catch(() => {});
    api<any>('/kanban/setup').then(setSetup).catch(() => {});
  };
  useEffect(load, [mode, JSON.stringify(f)]);
  if (!d) return <div className="text-sm text-slate-400">Loading…</div>;
  const cols = mode === 'phases' ? PHASE_COLS(d.phases || []) : d.deliverable_columns;
  const colNames = mode === 'phases' ? (d.phases || []).map((p: any) => p.name) : d.deliverable_columns;
  const cards = d.cards || [];
  const move = async (card: any, col: string) => {
    try {
      await api('/kanban/move-card', 'POST', { entity_type: mode === 'phases' ? 'project' : 'deliverable', id: card.id, target_column: col });
      toast.push('success', `Moved ${card.id} → ${col}`); load();
    } catch (e: any) {
      if (e instanceof ApiError && e.data?.needs_evidence) { setEvidence({ id: card.id, col }); return; }
      toast.push('error', (e instanceof ApiError && e.data?.error) || String(e));
    }
  };
  const progs = setup?.programs || [];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-bold text-navy">{f.program_id ? (progs.find((p: any) => p.id === f.program_id)?.name || 'Program') : 'All Programs'} flow</h2>
        <div className="flex rounded-full border border-white/60 bg-white/40 p-0.5 text-[11px] font-semibold">
          <button onClick={() => setMode('phases')} className={cn('rounded-full px-3 py-1.5', mode === 'phases' && 'bg-navy text-white')}>Phase Flow</button>
          <button onClick={() => setMode('deliverables')} className={cn('rounded-full px-3 py-1.5', mode === 'deliverables' && 'bg-navy text-white')}>Deliverable Flow</button>
        </div>
        <select value={f.program_id} onChange={e => setF({ ...f, program_id: e.target.value })} className={cn(inputCls, 'w-auto py-1 text-xs')}><option value="">All Programs</option>{d.filter_options.programs.map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        <input value={f.q} onChange={e => setF({ ...f, q: e.target.value })} placeholder="Search…" className={cn(inputCls, 'w-40 py-1 text-xs')} />
        <select value={f.rag} onChange={e => setF({ ...f, rag: e.target.value })} className={cn(inputCls, 'w-auto py-1 text-xs')}><option value="">All RAG</option>{['on_track', 'at_risk', 'delayed', 'completed'].map(r => <option key={r}>{r}</option>)}</select>
        <label className="flex items-center gap-1 text-[11px] font-semibold text-slate-600"><input type="checkbox" checked={f.strict === '1'} onChange={e => setF({ ...f, strict: e.target.checked ? '1' : '0' })} /> Strict</label>
        <span className="flex-1" />
        <CopyChartButton svgRef={boardRef} title="Program Flow" slug="program-flow" />
      </div>
      {setup && (
        <SetupFlowStepper active={2} steps={[
          { label: 'Customers', count: setup.customers?.length || 0, done: setup.setup_steps?.has_customers },
          { label: 'Contracts', count: setup.contracts?.length || 0, done: setup.setup_steps?.has_contracts },
          { label: 'Programs', count: progs.length, done: setup.setup_steps?.has_programs },
          { label: 'Map Projects', count: `${setup.projects?.length - (setup.unassigned_project_ids?.length || 0)} mapped / ${setup.unassigned_project_ids?.length || 0} unassigned`, done: setup.setup_steps?.has_mapped_projects },
          { label: 'Launch Period', done: setup.setup_steps?.has_periods },
        ]} />
      )}
      {selChain.length > 0 && <LineageRibbon chain={selChain} />}
      {mode === 'phases' && (d.gates || []).length > 0 && (
        <div className="glass-panel flex items-center gap-2 overflow-x-auto rounded-2xl px-3 py-2">
          <button onClick={() => setGatesOpen(!gatesOpen)} className="flex shrink-0 items-center gap-1.5 text-[11px] font-bold text-navy">
            Gates &amp; Milestones <span className="rounded-full bg-slate-200 px-1.5 text-[10px] tabular">{d.gates.length}</span> {gatesOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
          </button>
          {gatesOpen && (d.gates || []).map((g: any) => (
            <button key={g.id} onClick={() => setGateModal(g)} title={`${g.name} — ${g.scheduled_date || g.date}`}
              className="flex shrink-0 items-center gap-1.5 rounded-full border border-white/70 bg-white/60 px-2.5 py-1 text-[10px] font-semibold text-slate-700 hover:bg-white">
              <Diamond size={10} className={g.status === 'passed' ? 'text-emerald-600' : g.status === 'failed' || g.status === 'held' ? 'text-rose-500' : g.status === 'in_progress' || g.status === 'passed_with_conditions' ? 'text-amber-500' : 'text-slate-400'} />
              {g.id} · {(g.scheduled_date || g.date || '').slice(5)}
            </button>
          ))}
        </div>
      )}
      <KanbanBoard>
        {cols.map((col: string, ci: number) => {
          const colCards = cards.filter((c: any) => c.column_id === col);
          const name = colNames[ci] || col;
          const ph = (d.phases || [])[ci];
          const phaseGates = (d.gates || []).filter((g: any) => {
            const gd = g.scheduled_date || g.date || '';
            if (ph && ph.start_date && ph.end_date && gd) return ph.start_date <= gd && gd <= ph.end_date;
            return g.phase === ph?.id || g.phase === name;
          });
          return (
            <div key={col} className="flex items-start gap-1">
              <KanbanColumn title={name} count={colCards.length} wip={mode === 'deliverables' ? d.wip_limit : null} onDropCard={(id) => { const c = cards.find((x: any) => x.id === id); if (c) move(c, col); }}>
                {mode === 'phases' && phaseGates.length > 0 && (
                  <div className="-mt-1 mb-1 flex flex-wrap gap-1 px-1">
                    {phaseGates.slice(0, 2).map((g: any) => (
                      <button key={g.id} onClick={() => setGateModal(g)} className="rounded-full border border-white/70 bg-white/60 px-1.5 py-0.5 text-[9px] font-bold text-slate-600 hover:bg-white">◆ {g.id}</button>
                    ))}
                    {phaseGates.length > 2 && <span className="rounded-full bg-slate-200/70 px-1.5 py-0.5 text-[9px] font-bold text-slate-500">+{phaseGates.length - 2} more</span>}
                  </div>
                )}
                {colCards.map((c: any) => (
                  <KanbanCard key={c.id} cardId={c.id} rag={c.calculated_rag} title={`${c.id} · ${c.title}`} sub={c.owner || c.sap_phase || ''}
                    meta={<div className="flex flex-wrap gap-1">{c.is_generic_owner && <span className="rounded bg-amber-100 px-1 text-[9px] font-bold text-amber-700">Generic owner</span>}{c.is_unverified && <span className="rounded bg-amber-100 px-1 text-[9px] font-bold text-amber-700">Unverified</span>}{c.target_date && <span className="text-[9px] tabular text-slate-400">{c.target_date}</span>}</div>}
                    onMoveTargets={cols.filter((x: string) => x !== col)} onMove={(t) => move(c, t)}
                    onClick={() => mode === 'phases' ? dispatch({ type: 'openProject', projectId: c.id }) : setSelChain([{ label: c.program_name || 'Program' }, { label: c.project_id || c.id }, { label: c.title }])} />
                ))}
              </KanbanColumn>
            </div>
          );
        })}
      </KanbanBoard>
      <svg ref={boardRef} className="hidden" viewBox="0 0 10 10" />
      {gateModal && (
        <Modal title={`Gate ${gateModal.id}`} subtitle={gateModal.name} onClose={() => setGateModal(null)}
          footer={<button onClick={() => { setGateModal(null); window.dispatchEvent(new CustomEvent('hub:goto', { detail: 'gates' })); }} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white">View in Gates →</button>}>
          <div className="space-y-1 text-xs text-slate-600">
            <div><b>Name:</b> {gateModal.name}</div>
            <div><b>Scheduled:</b> {gateModal.scheduled_date || gateModal.date}</div>
            <div><b>Chair:</b> {gateModal.chair || '—'}</div>
            <div><b>Status:</b> <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold">{gateModal.status}</span></div>
          </div>
        </Modal>
      )}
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
      {conflict && <ConfirmDialog title="Move project?" message={`${conflict.project_id}: ${conflict.current_program_name} → ${conflict.target_program_id}?`} onCancel={() => setConflict(null)} onConfirm={async () => { await api('/kanban/move-project-program', 'POST', { project_id: conflict.project_id, target_program_id: conflict.target_program_id, confirm_move: true }); setConflict(null); toast.push('success', 'Moved ✓'); load(); }} />}
    </div>
  );
}
