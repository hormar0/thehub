import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Diamond } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { cn } from '../../utils';
import { ErrorState, LoadingState, inputCls } from '../ui';
import { Modal, useToast } from '../Dialog';
import { useHub } from '../../store/HubContext';
import { KanbanBoard, KanbanColumn, KanbanCard, SetupFlowStepper, LineageRibbon } from '../kanban/Kanban';

export default function ProgramFlowView() {
  const toast = useToast();
  const { dispatch } = useHub();
  const [mode, setMode] = useState<'phases' | 'deliverables'>('phases');
  const [data, setData] = useState<any>(null);
  const [setup, setSetup] = useState<any>(null);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState({ program_id: '', q: '', rag: '', strict: '0' });
  const [evidence, setEvidence] = useState<{ id: string; col: string } | null>(null);
  const [evidenceLink, setEvidenceLink] = useState('');
  const [gatesOpen, setGatesOpen] = useState(true);
  const [gateModal, setGateModal] = useState<any | null>(null);
  const [chain, setChain] = useState<Array<{ label: string; missing?: boolean }>>([]);
  const load = useCallback(() => {
    const params = new URLSearchParams({ mode, ...Object.fromEntries(Object.entries(filters).filter(([, value]) => value).map(([key, value]) => [key === 'strict' ? 'strict_governance' : key, value])) });
    Promise.all([api<any>('/kanban/program-flow?' + params.toString()), api<any>('/kanban/setup')]).then(([flow, setupData]) => {
      setData(flow);
      setSetup(setupData);
      setError('');
    }).catch(reason => setError(String(reason)));
  }, [mode, filters]);
  useEffect(() => { load(); }, [load]);
  if (!data) return error ? <ErrorState message={error} /> : <LoadingState />;
  const columns = mode === 'phases' ? (data.phases || []).map((phase: any) => phase.id) : (data.deliverable_columns || []);
  const columnNames = mode === 'phases' ? (data.phases || []).map((phase: any) => phase.name) : columns;
  const cards = data.cards || [];
  const programs = setup?.programs || [];
  const move = async (card: any, column: string) => {
    try {
      await api('/kanban/move-card', 'POST', { entity_type: mode === 'phases' ? 'project' : 'deliverable', id: card.id, target_column: column });
      toast.push('success', `Moved ${card.id} → ${column}`);
      load();
    } catch (reason) {
      if (reason instanceof ApiError && reason.data?.needs_evidence) {
        setEvidence({ id: card.id, col: column });
        setEvidenceLink('');
        return;
      }
      toast.push('error', reason instanceof ApiError ? String(reason.data?.error || reason.message) : String(reason));
    }
  };
  const setupSteps = setup ? [
    { label: 'Customers', count: setup.customers?.length || 0, done: setup.setup_steps?.has_customers },
    { label: 'Contracts', count: setup.contracts?.length || 0, done: setup.setup_steps?.has_contracts },
    { label: 'Programs', count: programs.length, done: setup.setup_steps?.has_programs },
    { label: 'Map Projects', count: `${(setup.projects?.length || 0) - (setup.unassigned_project_ids?.length || 0)} mapped / ${setup.unassigned_project_ids?.length || 0} unassigned`, done: setup.setup_steps?.has_mapped_projects },
    { label: 'Launch Period', done: setup.setup_steps?.has_periods },
  ] : [];
  const firstIncomplete = setupSteps.findIndex(step => !step.done);
  const activeStep = firstIncomplete < 0 ? Math.max(0, setupSteps.length - 1) : firstIncomplete;
  return (
    <div className="min-w-0 space-y-3">
      {error && <ErrorState message={error} />}
      <div className="flex flex-wrap items-center gap-2"><h2 className="text-lg font-bold text-navy">{filters.program_id ? (programs.find((program: any) => program.id === filters.program_id)?.name || 'Program') : 'All Programs'} flow</h2><div className="flex rounded-full border border-slate-200 bg-white/40 p-0.5 text-[11px] font-semibold"><button type="button" aria-pressed={mode === 'phases'} onClick={() => setMode('phases')} className={cn('rounded-full px-3 py-1.5', mode === 'phases' && 'bg-navy text-white')}>Phase Flow</button><button type="button" aria-pressed={mode === 'deliverables'} onClick={() => setMode('deliverables')} className={cn('rounded-full px-3 py-1.5', mode === 'deliverables' && 'bg-navy text-white')}>Deliverable Flow</button></div><select aria-label="Program filter" value={filters.program_id} onChange={event => setFilters({ ...filters, program_id: event.target.value })} className={cn(inputCls, 'w-auto max-w-full py-1 text-xs')}><option value="">All Programs</option>{data.filter_options.programs.map((program: any) => <option key={program.id} value={program.id}>{program.name}</option>)}</select><input aria-label="Search flow" value={filters.q} onChange={event => setFilters({ ...filters, q: event.target.value })} placeholder="Search…" className={cn(inputCls, 'w-40 max-w-full py-1 text-xs')} /><select aria-label="RAG filter" value={filters.rag} onChange={event => setFilters({ ...filters, rag: event.target.value })} className={cn(inputCls, 'w-auto py-1 text-xs')}><option value="">All RAG</option>{['on_track', 'at_risk', 'delayed', 'completed'].map(rag => <option key={rag}>{rag}</option>)}</select><label className="flex items-center gap-1 text-[11px] font-semibold text-slate-600"><input type="checkbox" checked={filters.strict === '1'} onChange={event => setFilters({ ...filters, strict: event.target.checked ? '1' : '0' })} />Strict</label></div>
      {setup && <SetupFlowStepper active={activeStep} steps={setupSteps} />}
      {chain.length > 0 && <div className="flex items-center gap-2"><div className="min-w-0 flex-1"><LineageRibbon chain={chain} /></div><button type="button" onClick={() => setChain([])} className={cn(inputCls, 'w-auto px-2 py-1 text-[10px]')}>Clear</button></div>}
      {mode === 'phases' && (data.gates || []).length > 0 && <div className="glass-panel flex max-w-full items-center gap-2 overflow-x-auto rounded-2xl px-3 py-2"><button type="button" aria-expanded={gatesOpen} onClick={() => setGatesOpen(current => !current)} className="flex shrink-0 items-center gap-1.5 text-[11px] font-bold text-navy">Gates & Milestones <span className="rounded-full bg-slate-200 px-1.5 text-[10px] tabular">{data.gates.length}</span>{gatesOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}</button>{gatesOpen && data.gates.map((gate: any) => <button type="button" key={gate.id} onClick={() => setGateModal(gate)} title={`${gate.name} — ${gate.scheduled_date || gate.date}`} className="flex shrink-0 items-center gap-1.5 rounded-full border border-slate-200 bg-white/60 px-2.5 py-1 text-[10px] font-semibold text-slate-700 hover:bg-white"><Diamond size={10} className={gate.status === 'passed' ? 'text-emerald-600' : ['failed', 'held'].includes(gate.status) ? 'text-rose-500' : ['in_progress', 'passed_with_conditions'].includes(gate.status) ? 'text-amber-500' : 'text-slate-400'} />{gate.id} · {(gate.scheduled_date || gate.date || '').slice(5)}</button>)}</div>}
      <KanbanBoard>{columns.map((column: string, columnIndex: number) => {
        const columnCards = cards.filter((card: any) => card.column_id === column);
        const name = columnNames[columnIndex] || column;
        const phase = (data.phases || [])[columnIndex];
        const phaseGates = (data.gates || []).filter((gate: any) => {
          const gateDate = gate.scheduled_date || gate.date || '';
          if (phase?.start_date && phase?.end_date && gateDate) return phase.start_date <= gateDate && gateDate <= phase.end_date;
          return gate.phase === phase?.id || gate.phase === name;
        });
        return <KanbanColumn key={column} title={name} count={columnCards.length} wip={mode === 'deliverables' ? data.wip_limit : null} onDropCard={id => { const card = cards.find((item: any) => item.id === id); if (card) move(card, column); }}>
          {mode === 'phases' && phaseGates.length > 0 && <div className="-mt-1 mb-1 flex flex-wrap gap-1 px-1">{phaseGates.slice(0, 2).map((gate: any) => <button type="button" key={gate.id} onClick={() => setGateModal(gate)} className="rounded-full border border-slate-200 bg-white/60 px-1.5 py-0.5 text-[9px] font-bold text-slate-600 hover:bg-white">◆ {gate.id}</button>)}{phaseGates.length > 2 && <span className="rounded-full bg-slate-200/70 px-1.5 py-0.5 text-[9px] font-bold text-slate-500">+{phaseGates.length - 2} more</span>}</div>}
          {columnCards.map((card: any) => <KanbanCard key={card.id} cardId={card.id} rag={card.calculated_rag} title={`${card.id} · ${card.title}`} sub={card.owner || card.sap_phase || ''} meta={<div className="flex flex-wrap gap-1">{card.is_generic_owner && <span className="rounded bg-amber-100 px-1 text-[9px] font-bold text-amber-700">Generic owner</span>}{card.is_unverified && <span className="rounded bg-amber-100 px-1 text-[9px] font-bold text-amber-700">Unverified</span>}{card.target_date && <span className="text-[9px] tabular text-slate-400">{card.target_date}</span>}</div>} onMoveTargets={columns.filter((target: string) => target !== column)} onMove={target => move(card, target)} onClick={() => mode === 'phases' ? dispatch({ type: 'openProject', projectId: card.id }) : setChain([{ label: card.program_name || 'Program' }, { label: card.project_id || card.id }, { label: card.title }])} />)}
        </KanbanColumn>;
      })}</KanbanBoard>
      {gateModal && <Modal title={`Gate ${gateModal.id}`} subtitle={gateModal.name} onClose={() => setGateModal(null)} footer={<button type="button" onClick={() => { setGateModal(null); dispatch({ type: 'setView', view: 'gates' }); }} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white">View in Gates →</button>}><div className="space-y-1 text-xs text-slate-600"><div><b>Name:</b> {gateModal.name}</div><div><b>Scheduled:</b> {gateModal.scheduled_date || gateModal.date}</div><div><b>Chair:</b> {gateModal.chair || '—'}</div><div><b>Status:</b> <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold">{gateModal.status}</span></div></div></Modal>}
      {evidence && <Modal title="Evidence required" subtitle={`Moving ${evidence.id} to "${evidence.col}" — link evidence to complete, or move as Unverified.`} onClose={() => setEvidence(null)} footer={<><button type="button" onClick={() => setEvidence(null)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">Cancel</button><button type="button" onClick={async () => { await api('/kanban/move-card', 'POST', { entity_type: 'deliverable', id: evidence.id, target_column: evidence.col, confirm_unverified: true }); setEvidence(null); toast.push('success', 'Moved as Unverified'); load(); }} className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-white">Move as Unverified</button><button type="button" onClick={async () => { await api('/kanban/move-card', 'POST', { entity_type: 'deliverable', id: evidence.id, target_column: evidence.col, evidence_link: evidenceLink }); setEvidence(null); toast.push('success', 'Completed with evidence'); load(); }} disabled={!evidenceLink} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40">Save evidence & complete</button></>}><label className="block text-[11px] font-semibold text-slate-500">Evidence URL<input autoFocus type="url" value={evidenceLink} onChange={event => setEvidenceLink(event.target.value)} placeholder="https://…" className={inputCls + ' mt-1 py-1.5 text-xs'} /></label></Modal>}
    </div>
  );
}
