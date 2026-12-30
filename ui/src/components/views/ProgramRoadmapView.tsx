import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Flag, Link2, ListOrdered, Milestone, Settings2, Shapes, Sparkles, Waves, X } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { cn } from '../../utils';
import { useHub } from '../../store/HubContext';
import { copyRoadmapSlide } from '../../lib/roadmapSlideExport';
import { createRoadmapLayout, orthogonalDependencyPath, type RoadmapRow } from '../../lib/roadmapLayout';
import { Card, EmptyState, ErrorState, LoadingState, inputCls } from '../ui';
import { ConfirmDialog, FormField, Modal, useToast } from '../Dialog';
import RowActionMenu, { ActionMenu } from '../RowActionMenu';

const errorText = (reason: unknown) => reason instanceof ApiError ? String(reason.data?.error || reason.message) : String(reason);
const secondaryCls = 'rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600';
const primaryCls = 'rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40';

function ScopeList({ projects, onOpen }: { projects: any[]; onOpen: (projectId: string) => void }) {
  if (!projects.length) return <div className="px-1 py-1 text-[9px] text-slate-500">No entity scope assigned</div>;
  return <div className="space-y-0.5">{projects.map(project => {
    const scopes = project.entity_scopes?.length ? project.entity_scopes : [{ id: project.entity_id, name: project.entity_name }];
    const scopeNames = scopes.map((scope: any) => scope.name).filter(Boolean);
    return <button type="button" key={project.id} onClick={event => { event.stopPropagation(); onOpen(project.id); }} className="block w-full rounded bg-white/85 px-1.5 py-0.5 text-left text-[9px] font-semibold text-slate-700 hover:bg-blue-50" title={`${project.id} · ${project.name} · ${scopeNames.join(', ') || 'No entity'}`}><span className="block truncate">{project.id} · {project.name}</span><span className="mt-0.5 flex flex-wrap gap-1">{scopeNames.length ? scopes.map((scope: any) => <span key={scope.id} className="rounded-full bg-blue-100 px-1.5 py-0.5 text-[8px] font-normal text-blue-800">{scope.name}</span>) : <span className="text-[8px] font-normal text-slate-500">No entity scope</span>}</span></button>;
  })}</div>;
}

export default function ProgramRoadmapView() {
  const toast = useToast();
  const { dispatch } = useHub();
  const [data, setData] = useState<any>(null);
  const [programId, setProgramId] = useState('');
  const [error, setError] = useState('');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [linkMode, setLinkMode] = useState(false);
  const [linkSource, setLinkSource] = useState<string | null>(null);
  const [inspector, setInspector] = useState<RoadmapRow | null>(null);
  const [settingsForm, setSettingsForm] = useState<any | null>(null);
  const [tracksOpen, setTracksOpen] = useState(false);
  const [newTrack, setNewTrack] = useState('');
  const [trackDelete, setTrackDelete] = useState<any | null>(null);
  const [addType, setAddType] = useState<null | 'wave' | 'milestone' | 'go_live'>(null);
  const [newItem, setNewItem] = useState<any>({ title: '', track_id: '', start_date: '', end_date: '' });
  const [assignFor, setAssignFor] = useState<string | null>(null);
  const [placeFor, setPlaceFor] = useState<string | null>(null);
  const [placeForm, setPlaceForm] = useState<any>({ track_id: '', start_date: '', end_date: '' });
  const [unbundle, setUnbundle] = useState<RoadmapRow | null>(null);
  const [prepopulate, setPrepopulate] = useState(false);
  const drawerCloseRef = useRef<HTMLButtonElement>(null);
  const layout = useMemo(() => data ? createRoadmapLayout(data) : null, [data]);

  const load = useCallback(() => {
    api<any>('/roadmap?program_id=' + encodeURIComponent(programId) + '&view_mode=consolidated').then(result => {
      setData(result);
      setError('');
      if (!programId) setProgramId(result.program_id);
    }).catch(reason => setError(errorText(reason)));
  }, [programId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setPaletteOpen(false);
      setLinkMode(false);
      setLinkSource(null);
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, []);
  useEffect(() => {
    if (!paletteOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    drawerCloseRef.current?.focus();
    return () => previous?.focus();
  }, [paletteOpen]);

  if (!data || !layout) return error ? <ErrorState message={error} /> : <LoadingState label="Loading roadmap…" />;
  const programName = (data.programs || []).find((program: any) => program.id === data.program_id)?.name || '';
  const unplaced: string[] = data.unplaced_projects || [];
  const allRows = Object.values(layout.rowsByTrack).flat();
  const openProject = (projectId: string) => dispatch({ type: 'openProject', projectId });
  const mutate = async (path: string, body: any, message: string) => {
    try {
      await api(path, 'POST', body);
      toast.push('success', message);
      load();
      return true;
    } catch (reason) {
      toast.push('error', errorText(reason));
      return false;
    }
  };
  const openAdd = (type: 'wave' | 'milestone' | 'go_live') => {
    setAddType(type);
    setNewItem({ title: type === 'wave' ? 'New Wave Group' : type === 'milestone' ? 'New Milestone' : 'Go-Live', track_id: data.tracks[0]?.id || '', start_date: data.today, end_date: data.today });
    setPaletteOpen(false);
  };
  const openPlace = (projectId: string) => {
    const project = (data.all_program_projects || []).find((item: any) => item.id === projectId);
    setPlaceFor(projectId);
    setPlaceForm({ track_id: data.tracks[0]?.id || '', start_date: project?.start_date || data.today, end_date: project?.end_date || project?.start_date || data.today });
  };
  const selectRow = async (row: RoadmapRow) => {
    if (!linkMode) {
      setInspector(row);
      return;
    }
    if (!linkSource) {
      setLinkSource(row.id);
      return;
    }
    if (linkSource === row.id) {
      setLinkSource(null);
      return;
    }
    const ok = await mutate('/roadmap/dependencies/save', { program_id: data.program_id, source_item_id: linkSource, target_item_id: row.id, dependency_type: 'FS' }, 'Dependency linked');
    if (ok) {
      setLinkSource(null);
      setLinkMode(false);
    }
  };
  const exportRoadmap = async (mode: 'clipboard' | 'download') => {
    try {
      const result = await copyRoadmapSlide(data, mode);
      if (result === 'clipboard') toast.push('success', 'Roadmap copied — press Ctrl+V in PowerPoint');
    } catch (reason) { toast.push('error', errorText(reason)); }
  };
  const palette = <div className="space-y-4">
    <section><h3 className="mb-1 text-[10px] font-bold uppercase text-slate-500">Shapes</h3><div className="grid grid-cols-2 gap-2">{[
      { type: 'wave' as const, label: 'Wave Group', icon: Waves },
      { type: 'milestone' as const, label: 'Milestone ◆', icon: Milestone },
      { type: 'go_live' as const, label: 'Go-Live ◆', icon: Flag },
    ].map(shape => <button type="button" key={shape.type} onClick={() => openAdd(shape.type)} className="flex flex-col items-center gap-1 rounded-xl border border-slate-200 bg-white/60 px-2 py-2 text-[10px] font-bold text-slate-700 hover:bg-blue-50"><shape.icon size={15} className="text-blue-700" />{shape.label}</button>)}<button type="button" onClick={() => { setLinkMode(current => !current); setLinkSource(null); setPaletteOpen(false); }} className={cn('flex flex-col items-center gap-1 rounded-xl border border-slate-200 bg-white/60 px-2 py-2 text-[10px] font-bold text-slate-700 hover:bg-blue-50', linkMode && 'border-blue-400 bg-blue-50')}><Link2 size={15} className="text-blue-700" />Dependency ↳</button></div></section>
    <section><h3 className="mb-1 text-[10px] font-bold uppercase text-slate-500">Shapes & Projects · Unplaced ({unplaced.length})</h3><div className="max-h-[50dvh] space-y-1 overflow-y-auto">{unplaced.map(projectId => { const project = (data.all_program_projects || []).find((item: any) => item.id === projectId); return <div key={projectId} className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white/60 py-1 pl-2 pr-0.5 text-[11px] font-semibold text-slate-700"><span className="min-w-0 flex-1 truncate" title={project?.entity_name || 'No entity scope'}>{projectId} · {project?.name}<span className="block truncate text-[9px] font-normal text-slate-500">{project?.entity_name || 'No entity scope'}</span></span><RowActionMenu label={`Actions for ${projectId}`} actions={[{ label: 'Add to Wave…', onClick: () => { setAssignFor(projectId); setPaletteOpen(false); } }, { label: 'Place on Lane…', onClick: () => { openPlace(projectId); setPaletteOpen(false); } }]} /></div>; })}{unplaced.length === 0 && <div className="text-[10px] text-slate-500">All projects placed</div>}</div></section>
  </div>;

  return (
    <div className="min-w-0 space-y-2">
      {error && <ErrorState message={error} />}
      <header className="flex w-full max-w-full flex-wrap items-center gap-2 overflow-visible rounded-2xl border border-slate-200 bg-white/50 px-2 py-1.5">
        <div className="min-w-0 flex-1 basis-36"><h2 className="truncate text-sm font-bold text-navy">Program Roadmap</h2><div className="truncate text-[10px] text-slate-500">{programName} · {layout.startYear}–{layout.endYear}</div></div>
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5">
          <select aria-label="Roadmap program" value={programId} onChange={event => setProgramId(event.target.value)} className={cn(inputCls, 'w-28 min-w-0 max-w-full py-1 text-xs sm:w-40')}>{data.programs.map((program: any) => <option key={program.id} value={program.id}>{program.name}</option>)}</select>
          <button type="button" onClick={() => setSettingsForm({ start_year: layout.startYear, length_years: layout.lengthYears, snap_unit: data.settings?.snap_unit || 'month' })} className="btn-glass shrink-0 px-2 py-1.5 text-[10px] font-bold sm:px-3 sm:text-xs" title="Configure roadmap years and length">{layout.startYear}–{layout.endYear} ({layout.lengthYears} yrs)</button>
          <button type="button" aria-expanded={paletteOpen} onClick={() => setPaletteOpen(true)} className="btn-glass flex shrink-0 items-center gap-1 px-2 py-1.5 text-[10px] font-bold sm:px-3 sm:text-xs"><Shapes size={13} />Palette ({unplaced.length})</button>
          <ActionMenu label="Roadmap actions" actions={[
            { label: '+ Add Wave Group', icon: Waves, onClick: () => openAdd('wave') },
            { label: '+ Add Milestone', icon: Milestone, onClick: () => openAdd('milestone') },
            { label: '+ Add Go-Live', icon: Flag, onClick: () => openAdd('go_live') },
            { label: 'Link Dependency Mode', icon: Link2, active: linkMode, onClick: () => { setLinkMode(current => !current); setLinkSource(null); } },
            { label: 'Configure Years & Length', icon: Settings2, divider: true, onClick: () => setSettingsForm({ start_year: layout.startYear, length_years: layout.lengthYears, snap_unit: data.settings?.snap_unit || 'month' }) },
            { label: 'Manage Tracks / Swimlanes', icon: ListOrdered, onClick: () => setTracksOpen(true) },
            { label: 'Auto-Populate from Projects', icon: Sparkles, onClick: () => setPrepopulate(true) },
            { label: 'Copy Slide to PPT', divider: true, onClick: () => exportRoadmap('clipboard') },
            { label: 'Download Roadmap PNG (2×)', onClick: () => exportRoadmap('download') },
          ]} />
        </div>
      </header>
      {linkMode && <div className="glass-panel flex items-center gap-2 rounded-xl px-3 py-1.5 text-[11px] font-semibold text-blue-700"><Link2 size={13} /><span className="min-w-0 flex-1">{linkSource ? `Linking from “${allRows.find(row => row.id === linkSource)?.title}” — select target item` : 'Select a source item, then a target item'}</span><button type="button" aria-label="Cancel dependency linking" onClick={() => { setLinkMode(false); setLinkSource(null); }} className="rounded-full p-1 hover:bg-white/70"><X size={12} /></button></div>}
      <div className="flex min-w-0 items-start gap-3">
        <Card className="hidden max-h-[calc(100dvh-9rem)] w-60 shrink-0 overflow-y-auto p-3 xl:block"><div className="mb-2 text-xs font-bold text-navy">Shapes & Projects</div>{palette}</Card>
        <Card className="min-w-0 flex-1 overflow-hidden p-0">
          <div className="max-w-full overflow-x-auto" data-testid="roadmap-canvas">
            <div className="relative" style={{ width: layout.width, height: layout.height, minWidth: '100%' }}>
              <div className="absolute left-0 right-0 top-0 h-9 bg-navy">{layout.years.map((year, index) => <div key={year} className="absolute top-0 flex h-9 items-center justify-center border-r border-white/20 text-xs font-bold text-white" style={{ left: layout.left + index * layout.yearWidth, width: layout.yearWidth }}>{year}</div>)}</div>
              {(data.tracks || []).map((track: any, trackIndex: number) => {
                const rows = layout.rowsByTrack[track.id] || [];
                const top = layout.trackTops[track.id] ?? layout.axisHeight + trackIndex * layout.trackHeight;
                const trackHeight = layout.trackHeights[track.id] ?? layout.trackHeight;
                return <section key={track.id} aria-label={`${track.name} swimlane`} className="absolute left-0 min-h-[84px] border-b border-slate-200" style={{ top, width: layout.width, height: trackHeight }}>
                  <div className="sticky left-0 z-30 flex h-full items-center justify-center px-2 text-center text-xs font-bold text-white" style={{ width: layout.left, background: track.color }}>{track.name}</div>
                  {rows.map(row => {
                    const left = layout.x(row.start_date);
                    const right = layout.x(row.end_date);
                    const topOffset = layout.rowTopById.get(row.id) ?? 12;
                    const point = row.kind === 'milestone' || row.kind === 'go_live';
                    const width = point ? 28 : Math.max(80, right - left);
                    if (row.kind === 'wave') return <div key={row.id} className="absolute z-10 rounded-xl border-2 border-dashed border-blue-600/70 bg-blue-500/10 p-1.5" style={{ left, top: topOffset, width: Math.max(190, width), minHeight: layout.rowHeightById.get(row.id) }}><button type="button" onClick={() => selectRow(row)} className="mb-1 block w-full truncate rounded-md bg-navy px-2 py-1 text-left text-[10px] font-bold text-white">{row.title} ({row.projects.length})</button><ScopeList projects={row.projects} onOpen={openProject} />{row.callout_items.length > 0 && <div className="mt-1 border-l-2 pl-1.5">{row.callout_items.slice(0, 3).map(item => <div key={item} className="truncate text-[9px] text-slate-500">{item}</div>)}</div>}</div>;
                    if (point) return <button type="button" key={row.id} onClick={() => selectRow(row)} className="absolute z-10 flex w-28 -translate-x-3 flex-col items-center rounded p-1 text-center hover:bg-white/50" style={{ left, top: topOffset }}><span aria-hidden="true" className="text-xl leading-4" style={{ color: row.kind === 'go_live' ? '#E85D3F' : '#0B2249' }}>◆</span><span className="mt-1 line-clamp-2 text-[9px] font-bold text-slate-600">{row.title}</span></button>;
                    return <button type="button" key={row.id} onClick={() => selectRow(row)} className="absolute z-10 flex h-8 items-center gap-1.5 truncate rounded-full px-3 text-left text-[10px] font-bold text-white shadow" style={{ left, top: topOffset, width, background: track.color }}><span className="h-2 w-2 shrink-0 rounded-full bg-white/80" /><span className="truncate">{row.title}</span></button>;
                  })}
                </section>;
              })}
              <svg aria-label="Roadmap dependency arrows" className="pointer-events-none absolute left-0 top-0 z-20" width={layout.width} height={layout.height} viewBox={`0 0 ${layout.width} ${layout.height}`}>
                <defs><marker id="roadmap-arrow" markerWidth="8" markerHeight="8" refX="7" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="#2563EB" /></marker><marker id="roadmap-arrow-violation" markerWidth="8" markerHeight="8" refX="7" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="#E85D3F" /></marker></defs>
                {(data.dependencies || []).map((dependency: any) => {
                  const source = allRows.find(row => row.id === dependency.source_item_id);
                  const target = allRows.find(row => row.id === dependency.target_item_id);
                  if (!source || !target) return null;
                  const sourceTrack = data.tracks.findIndex((track: any) => track.id === source.track_id);
                  const targetTrack = data.tracks.findIndex((track: any) => track.id === target.track_id);
                  if (sourceTrack < 0 || targetTrack < 0) return null;
                  const sourceY = (layout.trackTops[source.track_id] ?? layout.axisHeight + sourceTrack * layout.trackHeight) + (layout.rowTopById.get(source.id) ?? 12) + (layout.rowHeightById.get(source.id) ?? 44) / 2;
                  const targetY = (layout.trackTops[target.track_id] ?? layout.axisHeight + targetTrack * layout.trackHeight) + (layout.rowTopById.get(target.id) ?? 12) + (layout.rowHeightById.get(target.id) ?? 44) / 2;
                  const violation = Boolean(dependency.is_violation);
                  return <path key={dependency.id} data-dependency={dependency.id} d={orthogonalDependencyPath(layout.x(source.end_date), sourceY, layout.x(target.start_date), targetY)} fill="none" stroke={violation ? '#E85D3F' : '#2563EB'} strokeWidth="2" strokeDasharray={violation ? '6 4' : undefined} markerEnd={violation ? 'url(#roadmap-arrow-violation)' : 'url(#roadmap-arrow)'} />;
                })}
              </svg>
              {data.today && <div aria-hidden="true" className="pointer-events-none absolute bottom-7 top-9 z-0 border-l-2 border-dotted border-rose-400" style={{ left: layout.x(data.today) }} />}
              <div className="absolute left-0 right-0 border-t border-slate-300 bg-white/95" style={{ top: layout.height - layout.quarterHeight, height: layout.quarterHeight }}><div className="flex h-full" style={{ marginLeft: layout.left, width: layout.years.length * layout.yearWidth }}>{layout.years.map(year => [1, 2, 3, 4].map(quarter => <div key={`${year}-Q${quarter}`} className="flex items-center justify-center border-l border-slate-200 text-[10px] font-semibold text-slate-600" style={{ width: layout.yearWidth / 4 }}>Q{quarter}</div>))}</div></div>
            </div>
          </div>
        </Card>
      </div>
      <div className="flex flex-wrap gap-3 text-[10px] text-slate-500"><span>◆ coral = Go-Live</span><span>◆ navy = Milestone</span><span>Top axis: years · bottom axis: quarters</span><span>Orthogonal blue arrow = dependency · red dashed = conflict</span></div>
      {paletteOpen && createPortal(<div className="fixed inset-0 z-[90]"><button type="button" aria-label="Close Shapes and Projects drawer" className="absolute inset-0 bg-slate-950/45 backdrop-blur-sm" onClick={() => setPaletteOpen(false)} /><aside role="dialog" aria-modal="true" aria-labelledby="roadmap-palette-title" className="modal-surface absolute bottom-0 left-0 top-0 w-[min(320px,90vw)] overflow-y-auto border-r p-3 shadow-2xl"><div className="sticky top-0 z-10 -mx-3 mb-2 flex items-center justify-between border-b border-slate-200 bg-inherit px-3 py-2"><span id="roadmap-palette-title" className="text-xs font-bold text-navy">Shapes & Projects</span><button ref={drawerCloseRef} type="button" onClick={() => setPaletteOpen(false)} aria-label="Close Shapes and Projects" className="flex h-7 w-7 items-center justify-center rounded-full text-slate-500 hover:bg-white/80"><X size={14} /></button></div>{palette}</aside></div>, document.body)}
      {inspector && <Modal title={`${inspector.kind.replace('_', ' ')}: ${inspector.title}`} onClose={() => setInspector(null)} footer={<><button type="button" onClick={() => setInspector(null)} className={secondaryCls}>Close</button>{inspector.kind === 'wave' && <button type="button" onClick={() => { setUnbundle(inspector); setInspector(null); }} className="rounded-lg bg-rose-500 px-3 py-1.5 text-xs font-semibold text-white">Unbundle Wave</button>}{inspector.project_id && <button type="button" onClick={() => { const projectId = inspector.project_id!; setInspector(null); openProject(projectId); }} className={primaryCls}>Open Project Dashboard →</button>}</>}><div className="space-y-2 text-xs"><div><b>Track:</b> {data.tracks.find((track: any) => track.id === inspector.track_id)?.name}</div><div><b>Dates:</b> {inspector.start_date} → {inspector.end_date}</div>{inspector.calculated_rag && <div><b>RAG:</b> {inspector.calculated_rag}</div>}<div><b>Entity scope</b><div className="mt-1 rounded-lg border border-slate-200 p-2"><ScopeList projects={inspector.projects} onOpen={projectId => { setInspector(null); openProject(projectId); }} /></div></div></div></Modal>}
      {settingsForm && <Modal title="Roadmap Years & Length" onClose={() => setSettingsForm(null)} footer={<><button type="button" onClick={() => setSettingsForm(null)} className={secondaryCls}>Cancel</button><button type="button" onClick={async () => { const ok = await mutate('/roadmap/settings', { program_id: data.program_id, start_year: Number(settingsForm.start_year), length_years: Number(settingsForm.length_years), snap_unit: settingsForm.snap_unit }, 'Roadmap years saved'); if (ok) setSettingsForm(null); }} className={primaryCls}>Save</button></>}><div className="grid grid-cols-2 gap-2"><FormField label="Start year"><select value={settingsForm.start_year} onChange={event => setSettingsForm({ ...settingsForm, start_year: Number(event.target.value) })} className={inputCls + ' py-1.5 text-xs'}>{Array.from({ length: 16 }, (_, index) => new Date().getFullYear() - 5 + index).map(year => <option key={year} value={year}>{year}</option>)}</select></FormField><FormField label="Length"><select value={settingsForm.length_years} onChange={event => setSettingsForm({ ...settingsForm, length_years: Number(event.target.value) })} className={inputCls + ' py-1.5 text-xs'}>{[1, 2, 3, 4, 5, 6, 8, 10, 12].map(length => <option key={length} value={length}>{length} yrs</option>)}</select></FormField></div><div className="mt-2 text-[11px] text-slate-500">Timeline: {settingsForm.start_year}–{Number(settingsForm.start_year) + Number(settingsForm.length_years) - 1} · top years / bottom quarters</div></Modal>}
      {tracksOpen && <Modal title="Manage Tracks / Swimlanes" onClose={() => { setTracksOpen(false); setTrackDelete(null); }} footer={<button type="button" onClick={() => { setTracksOpen(false); setTrackDelete(null); }} className={secondaryCls}>Done</button>}><div className="space-y-1.5">{data.tracks.map((track: any) => <div key={track.id} className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white/60 px-2 py-1.5"><span className="h-3 w-3 rounded-full" style={{ background: track.color }} /><span className="flex-1 text-xs font-bold text-slate-700">{track.name}</span><RowActionMenu label={`Actions for ${track.name}`} actions={[{ label: 'Delete Track', destructive: true, onClick: () => setTrackDelete(track) }]} /></div>)}</div><div className="mt-3 flex gap-2"><input aria-label="New swimlane name" value={newTrack} onChange={event => setNewTrack(event.target.value)} placeholder="New swimlane name…" className={inputCls + ' flex-1 py-1.5 text-xs'} /><button type="button" onClick={async () => { if (!newTrack.trim()) return; const ok = await mutate('/roadmap/tracks/save', { program_id: data.program_id, name: newTrack.trim(), position: data.tracks.length }, 'Track added'); if (ok) setNewTrack(''); }} className={primaryCls}>+ Add</button></div>{trackDelete && <ConfirmDialog title={`Delete swimlane “${trackDelete.name}”?`} message="Only empty swimlanes can be deleted. Move projects, waves, and items first." destructive confirmLabel="Delete" onCancel={() => setTrackDelete(null)} onConfirm={async () => { const ok = await mutate('/roadmap/tracks/delete', { id: trackDelete.id }, 'Track deleted'); if (ok) setTrackDelete(null); }} />}</Modal>}
      {addType && <Modal title={addType === 'wave' ? 'Add Wave Group' : addType === 'milestone' ? 'Add Milestone' : 'Add Go-Live'} onClose={() => setAddType(null)} footer={<><button type="button" onClick={() => setAddType(null)} className={secondaryCls}>Cancel</button><button type="button" onClick={async () => { const ok = await mutate('/roadmap/items/save', { program_id: data.program_id, track_id: newItem.track_id, item_type: addType, title: newItem.title, start_date: newItem.start_date, end_date: addType === 'wave' ? newItem.end_date : newItem.start_date }, 'Added to roadmap'); if (ok) setAddType(null); }} disabled={!newItem.title || !newItem.track_id || !newItem.start_date || (addType === 'wave' && !newItem.end_date)} className={primaryCls}>Add to Roadmap</button></>}><FormField label="Title *"><input autoFocus value={newItem.title} onChange={event => setNewItem({ ...newItem, title: event.target.value })} className={inputCls + ' py-1.5 text-xs'} /></FormField><div className="grid grid-cols-1 gap-2 sm:grid-cols-2"><FormField label="Swimlane *"><select value={newItem.track_id} onChange={event => setNewItem({ ...newItem, track_id: event.target.value })} className={inputCls + ' py-1.5 text-xs'}><option value="">—</option>{data.tracks.map((track: any) => <option key={track.id} value={track.id}>{track.name}</option>)}</select></FormField><FormField label={addType === 'wave' ? 'Start date *' : 'Date *'}><input type="date" value={newItem.start_date} onChange={event => setNewItem({ ...newItem, start_date: event.target.value, end_date: addType === 'wave' ? newItem.end_date : event.target.value })} className={inputCls + ' py-1.5 text-xs'} /></FormField>{addType === 'wave' && <FormField label="End date *"><input type="date" value={newItem.end_date} onChange={event => setNewItem({ ...newItem, end_date: event.target.value })} className={inputCls + ' py-1.5 text-xs'} /></FormField>}</div></Modal>}
      {assignFor && <Modal title={`Add ${assignFor} to Wave`} onClose={() => setAssignFor(null)} footer={<button type="button" onClick={() => setAssignFor(null)} className={secondaryCls}>Cancel</button>}><div className="space-y-1.5">{allRows.filter(row => row.kind === 'wave').map(wave => <button type="button" key={wave.id} onClick={async () => { const ok = await mutate('/roadmap/waves/assign-project', { wave_item_id: wave.id, project_id: assignFor, program_id: data.program_id }, `${assignFor} added to ${wave.title}`); if (ok) setAssignFor(null); }} className="block w-full rounded-lg border border-slate-200 bg-white/60 px-3 py-2 text-left text-xs font-bold text-slate-700 hover:bg-blue-50">{wave.title}<span className="text-slate-400"> · {wave.projects.length} projects</span></button>)}{!allRows.some(row => row.kind === 'wave') && <EmptyState>No wave groups yet. Add one from the row menu.</EmptyState>}</div></Modal>}
      {placeFor && <Modal title={`Place ${placeFor} on Lane`} onClose={() => setPlaceFor(null)} footer={<><button type="button" onClick={() => setPlaceFor(null)} className={secondaryCls}>Cancel</button><button type="button" onClick={async () => { const project = data.all_program_projects.find((item: any) => item.id === placeFor); const ok = await mutate('/roadmap/items/save', { program_id: data.program_id, track_id: placeForm.track_id, item_type: 'project', title: project?.name || placeFor, project_id: placeFor, start_date: placeForm.start_date, end_date: placeForm.end_date }, `${placeFor} placed on roadmap`); if (ok) setPlaceFor(null); }} disabled={!placeForm.track_id || !placeForm.start_date || !placeForm.end_date} className={primaryCls}>Place as Individual Project</button></>}><FormField label="Swimlane *"><select value={placeForm.track_id} onChange={event => setPlaceForm({ ...placeForm, track_id: event.target.value })} className={inputCls + ' py-1.5 text-xs'}><option value="">—</option>{data.tracks.map((track: any) => <option key={track.id} value={track.id}>{track.name}</option>)}</select></FormField><div className="grid grid-cols-2 gap-2"><FormField label="Start date"><input type="date" value={placeForm.start_date} onChange={event => setPlaceForm({ ...placeForm, start_date: event.target.value })} className={inputCls + ' py-1.5 text-xs'} /></FormField><FormField label="End date"><input type="date" value={placeForm.end_date} onChange={event => setPlaceForm({ ...placeForm, end_date: event.target.value })} className={inputCls + ' py-1.5 text-xs'} /></FormField></div></Modal>}
      {unbundle && <ConfirmDialog title="Unbundle wave?" message={`Return ${unbundle.projects.length} projects to standalone bars. No projects are deleted.`} destructive confirmLabel="Unbundle" onCancel={() => setUnbundle(null)} onConfirm={async () => { const ok = await mutate('/roadmap/waves/delete', { id: unbundle.id }, 'Wave unbundled'); if (ok) setUnbundle(null); }} />}
      {prepopulate && <ConfirmDialog title="Auto-Populate Roadmap" message="Create standard swimlanes and classify existing projects into tracks and waves. Existing edits are kept." confirmLabel="Auto-Populate" onCancel={() => setPrepopulate(false)} onConfirm={async () => { const ok = await mutate('/roadmap/prepopulate', { program_id: data.program_id }, 'Roadmap populated'); if (ok) setPrepopulate(false); }} />}
    </div>
  );
}
