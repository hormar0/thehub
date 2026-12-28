import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { Card, inputCls } from '../ui';
import { cn } from '../../utils';
import { Modal, ConfirmDialog, FormField, useToast } from '../Dialog';
import { copyRoadmapSlide } from '../../lib/roadmapSlideExport';
import { Copy, Plus, Sparkles } from 'lucide-react';
import { useHub } from '../../store/HubContext';

const RAG_DOT: Record<string, string> = { green: '#10B981', amber: '#F59E0B', red: '#EF4444' };

export default function ProgramRoadmapView() {
  const toast = useToast();
  const { dispatch } = useHub();
  const [d, setD] = useState<any>(null);
  const [programId, setProgramId] = useState('');
  const [viewMode, setViewMode] = useState<'consolidated' | 'projects'>('consolidated');
  const [waveModal, setWaveModal] = useState(false);
  const [waveDel, setWaveDel] = useState<any | null>(null);
  const [wave, setWave] = useState<any>({ name: '', track_id: '', release_id: '', milestone_type: 'go_live', date_mode: 'auto', project_ids: [] as string[] });
  const [prepop, setPrepop] = useState(false);
  const load = () => api<any>('/roadmap?program_id=' + programId + '&view_mode=' + viewMode).then(x => { setD(x); if (!programId) setProgramId(x.program_id); }).catch(() => {});
  useEffect(() => { load(); }, [programId, viewMode]);
  if (!d) return <div className="text-sm text-slate-400">Loading roadmap…</div>;
  const years = [2025, 2026, 2027, 2028, 2029];
  const yearW = 190, left = 150, trackH = 170, top = 80;
  const x = (date: string) => !date ? left : left + ((+date.slice(0, 4) - 2025) + (+date.slice(5, 7) - 1) / 12) * yearW;
  const saveWave = async () => {
    await api('/roadmap/waves/save', 'POST', { ...wave, program_id: d.program_id });
    setWaveModal(false); toast.push('success', 'Wave saved ✓'); load();
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div><h2 className="text-lg font-bold text-navy">Program Roadmap</h2><div className="text-[11px] text-slate-500">{d.programs.find((p: any) => p.id === d.program_id)?.name || ''} · 2025–2029</div></div>
        <span className="flex-1" />
        <select value={programId} onChange={e => setProgramId(e.target.value)} className={cn(inputCls, 'w-auto py-1.5 text-xs')}>{d.programs.map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        <div className="flex rounded-full border border-white/60 bg-white/40 p-0.5 text-[11px] font-semibold">
          <button onClick={() => setViewMode('consolidated')} className={cn('rounded-full px-3 py-1.5', viewMode === 'consolidated' && 'bg-navy text-white')}>Waves & Projects</button>
          <button onClick={() => setViewMode('projects')} className={cn('rounded-full px-3 py-1.5', viewMode === 'projects' && 'bg-navy text-white')}>Individual Projects</button>
        </div>
        <button onClick={() => setPrepop(true)} className="btn-glass flex items-center gap-1 px-3 py-1.5 text-xs font-bold"><Sparkles size={13} /> Auto-Populate</button>
        <button onClick={async () => { const h = await copyRoadmapSlide(d); toast.push('success', h === 'clipboard' ? 'Roadmap copied — Ctrl+V in PowerPoint' : 'PNG downloaded'); }} className="btn-glass flex items-center gap-1 px-3 py-1.5 text-xs font-bold"><Copy size={13} /> Copy PPT</button>
        <button onClick={() => setWaveModal(true)} className="btn-glass-primary flex items-center gap-1 px-3 py-1.5 text-xs font-bold"><Plus size={13} /> Consolidate Wave</button>
      </div>
      <Card className="overflow-x-auto p-0">
        <div className="relative" style={{ minWidth: left + 5 * yearW + 40 }}>
          {years.map((y, i) => <div key={y} className="absolute top-0 h-9 text-center text-xs font-bold text-white" style={{ left: left + i * yearW, width: yearW, background: '#0B2249' }}>{y}</div>)}
          {d.releases.map((r: any) => <div key={r.id} className="absolute top-9 bottom-8 border-l border-dashed border-slate-400" style={{ left: x(r.release_date) }}><span className="absolute -top-0 left-1 text-[10px] font-bold text-slate-500">{r.code}</span></div>)}
          {(() => { const tx = x(new Date().toISOString().slice(0, 10)); return <div className="absolute top-9 bottom-8 border-l-2 border-dotted border-rose-500" style={{ left: tx }}><span className="absolute top-0 left-1 rounded bg-rose-500 px-1 text-[9px] font-bold text-white">Today</span></div>; })()}
          {d.tracks.map((t: any, ti: number) => (
            <div key={t.id} className="absolute flex" style={{ top: top + ti * trackH, height: trackH - 10, left: 0, right: 0 }}>
              <div className="sticky left-0 z-10 flex items-center justify-center text-xs font-bold text-white" style={{ width: left, background: t.color }}>{t.name}</div>
              {(d.bars || []).filter((b: any) => b.track_id === t.id).map((b: any) => {
                const bx = x(b.start_date), bw = Math.max(x(b.end_date) - bx, 50), by = top + ti * trackH + 18 + (b.lane_row || 0) * 40;
                return (
                  <div key={b.id} className="absolute" style={{ left: bx, top: by }}>
                    <button onClick={() => b.kind === 'wave' ? setWaveDel(b) : dispatch({ type: 'openProject', projectId: b.project_id })} className="flex h-7 items-center gap-1.5 rounded-full pr-5 text-[10px] font-bold text-white shadow" style={{ width: bw, background: t.color }}>
                      <span className="ml-2 h-2 w-2 rounded-full" style={{ background: RAG_DOT[b.calculated_rag] || '#10B981' }} />
                      <span className="truncate">{b.title}{b.kind === 'wave' ? ` (${b.projects.length})` : ''}</span>
                    </button>
                    <span className="absolute -right-1 top-1/2 h-3 w-3 -translate-y-1/2 rotate-45" style={{ background: b.milestone_type === 'template_complete' ? '#0B2249' : '#E85D3F' }} />
                    {b.callout_items?.length > 0 && <div className="mt-0.5 border-l-2 pl-1.5" style={{ borderColor: t.color }}>{b.callout_items.slice(0, 5).map((c: string) => <div key={c} className="text-[9px] text-slate-500">{c}</div>)}</div>}
                  </div>
                );
              })}
            </div>
          ))}
          <div style={{ height: top + d.tracks.length * trackH + 20 }} />
        </div>
      </Card>
      <div className="flex flex-wrap gap-3 text-[10px] text-slate-500"><span>◆ coral = Go-Live</span><span>◆ navy = Template Complete</span><span>┆ dotted red = Today</span><span>L01_2026… = releases</span></div>
      {waveModal && (
        <Modal wide title="Consolidate Wave" onClose={() => setWaveModal(false)} footer={<><button onClick={() => setWaveModal(false)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">Cancel</button><button onClick={saveWave} disabled={!wave.name || !wave.track_id || wave.project_ids.length < 1} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40">Save Wave</button></>}>
          <FormField label="Wave Name *"><input autoFocus value={wave.name} onChange={e => setWave({ ...wave, name: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'} /></FormField>
          <div className="grid grid-cols-2 gap-2">
            <FormField label="Track *"><select value={wave.track_id} onChange={e => setWave({ ...wave, track_id: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'}><option value="">—</option>{d.tracks.map((t: any) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></FormField>
            <FormField label="Release"><select value={wave.release_id} onChange={e => setWave({ ...wave, release_id: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'}><option value="">—</option>{d.releases.map((r: any) => <option key={r.id} value={r.id}>{r.code} · {r.release_date}</option>)}</select></FormField>
            <FormField label="Milestone"><select value={wave.milestone_type} onChange={e => setWave({ ...wave, milestone_type: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'}><option value="go_live">Go-Live (coral ◆)</option><option value="template_complete">Template Complete (navy ◆)</option><option value="none">None</option></select></FormField>
          </div>
          <FormField label="Projects to consolidate">
            <div className="max-h-40 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2">
              {(d.bars || []).filter((b: any) => b.kind === 'project').map((b: any) => (
                <label key={b.project_id} className="flex items-center gap-2 text-[11px]"><input type="checkbox" checked={wave.project_ids.includes(b.project_id)} onChange={e => setWave({ ...wave, project_ids: e.target.checked ? [...wave.project_ids, b.project_id] : wave.project_ids.filter((x: string) => x !== b.project_id) })} /> {b.project_id} · {b.title} <span className="text-slate-400">{b.start_date} → {b.end_date}</span></label>
              ))}
            </div>
          </FormField>
        </Modal>
      )}
      {waveDel && (
        <Modal title={`Wave: ${waveDel.title}`} onClose={() => setWaveDel(null)} footer={<>
          <button onClick={() => setWaveDel(null)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">Close</button>
          <ConfirmDialogTrigger wave={waveDel} onDone={() => { setWaveDel(null); load(); }} />
        </>}>
          <div className="space-y-1 text-xs"><div><b>Dates:</b> {waveDel.start_date} → {waveDel.end_date} ({waveDel.date_mode})</div><div><b>RAG:</b> {waveDel.calculated_rag} · <b>Progress:</b> {waveDel.progress_pct}%</div>
            {(waveDel.projects || []).map((p: any) => <button key={p.id} onClick={() => { setWaveDel(null); dispatch({ type: 'openProject', projectId: p.id }); }} className="block w-full rounded border border-slate-100 px-2 py-1 text-left font-semibold hover:bg-slate-50">{p.id} · {p.name} →</button>)}
          </div>
        </Modal>
      )}
      {prepop && (
        <ConfirmDialog title="Auto-Populate Roadmap" message="Create the 5 standard swimlanes, L01 release markers, and classify existing projects into tracks/waves? Idempotent — existing edits are kept." confirmLabel="Auto-Populate"
          onCancel={() => setPrepop(false)}
          onConfirm={async () => { await api('/roadmap/prepopulate', 'POST', { program_id: d.program_id }); setPrepop(false); toast.push('success', 'Roadmap populated ✓'); load(); }} />
      )}
    </div>
  );
}
function ConfirmDialogTrigger({ wave, onDone }: { wave: any; onDone: () => void }) {
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  return confirm ? <ConfirmDialog title="Unbundle wave?" message={`Return ${wave.projects.length} projects to standalone bars? No projects are deleted.`} destructive confirmLabel="Unbundle" onCancel={() => setConfirm(false)} onConfirm={async () => { await api('/roadmap/waves/delete', 'POST', { id: wave.id }); toast.push('success', 'Wave unbundled ✓'); setConfirm(false); onDone(); }} />
    : <button onClick={() => setConfirm(true)} className="rounded-lg bg-rose-500 px-3 py-1.5 text-xs font-semibold text-white">Unbundle Wave</button>;
}
