import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { Card, inputCls } from '../ui';
import { cn } from '../../utils';
import { Modal, ConfirmDialog, FormField, useToast } from '../Dialog';
import { copyRoadmapSlide } from '../../lib/roadmapSlideExport';
import RowActionMenu, { ActionMenu } from '../RowActionMenu';
import { Sparkles, Link2, Shapes, Milestone, Flag, Settings2, ListOrdered, Waves, X } from 'lucide-react';
import { useHub } from '../../store/HubContext';

const RAG_DOT: Record<string, string> = { green: '#10B981', amber: '#F59E0B', red: '#EF4444' };

export default function ProgramRoadmapView() {
  const toast = useToast();
  const { dispatch } = useHub();
  const [d, setD] = useState<any>(null);
  const [programId, setProgramId] = useState('');
  const [viewMode] = useState<'consolidated' | 'projects'>('consolidated');
  const [waveDel, setWaveDel] = useState<any | null>(null);
  const [prepop, setPrepop] = useState(false);
  const [linkMode, setLinkMode] = useState(false);
  const [linkSrc, setLinkSrc] = useState<string | null>(null);
  const [insp, setInsp] = useState<any | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsForm, setSettingsForm] = useState<any>(null);
  const [tracksOpen, setTracksOpen] = useState(false);
  const [newTrack, setNewTrack] = useState('');
  const [trackDel, setTrackDel] = useState<any | null>(null);
  const [addType, setAddType] = useState<null | 'wave' | 'milestone' | 'go_live'>(null);
  const [newItem, setNewItem] = useState<any>({ title: '', track_id: '', start_date: '', end_date: '' });
  const [assignFor, setAssignFor] = useState<string | null>(null);
  const [placeFor, setPlaceFor] = useState<string | null>(null);
  const [placeTrack, setPlaceTrack] = useState('');
  const load = () => api<any>('/roadmap?program_id=' + programId + '&view_mode=' + viewMode).then(x => { setD(x); if (!programId) setProgramId(x.program_id); }).catch(() => {});
  useEffect(() => { load(); }, [programId, viewMode]);
  if (!d) return <div className="text-sm text-slate-400">Loading roadmap…</div>;
  const st = d.settings || { start_year: 2025, length_years: 5, snap_unit: 'month' };
  const startYear = st.start_year || 2025, lengthYears = st.length_years || 5;
  const endYear = startYear + lengthYears - 1;
  const progName = (d.programs || []).find((p: any) => p.id === d.program_id)?.name || '';
  const years = Array.from({ length: lengthYears }, (_, i) => startYear + i);
  const yearW = 190, left = 150, trackH = 170, top = 80;
  const x = (date: string) => !date ? left : left + ((+date.slice(0, 4) - startYear) + (+date.slice(5, 7) - 1) / 12) * yearW;
  const openAdd = (t: 'wave' | 'milestone' | 'go_live') => {
    const today = d.today || '2026-06-30';
    setAddType(t);
    setNewItem({ title: t === 'wave' ? 'New Wave Group' : t === 'milestone' ? 'New Milestone' : 'Go-Live', track_id: (d.tracks || [])[0]?.id || '', start_date: today, end_date: today });
  };
  const saveNewItem = async () => {
    await api('/roadmap/items/save', 'POST', { program_id: d.program_id, track_id: newItem.track_id, item_type: addType, title: newItem.title, start_date: newItem.start_date, end_date: addType === 'wave' ? newItem.end_date : newItem.start_date });
    setAddType(null); toast.push('success', 'Added to roadmap ✓'); load();
  };
  const openSettings = () => { setSettingsForm({ start_year: startYear, length_years: lengthYears, snap_unit: st.snap_unit || 'month' }); setSettingsOpen(true); };
  const unplaced: string[] = d.unplaced_projects || [];
  const palette = (
    <div className="space-y-3">
      <div>
        <div className="mb-1 text-[10px] font-bold uppercase text-slate-400">Shapes</div>
        <div className="grid grid-cols-2 gap-2">
          {[ { t: 'wave' as const, label: 'Wave Group', icon: Waves }, { t: 'milestone' as const, label: 'Milestone ◆', icon: Milestone }, { t: 'go_live' as const, label: 'Go-Live ◆', icon: Flag }, { t: 'dep' as const, label: 'Dependency ↳', icon: Link2 } ].map(s => (
            <button key={s.t} onClick={() => { if (s.t === 'dep') { setLinkMode(true); setLinkSrc(null); } else openAdd(s.t); setPaletteOpen(false); }}
              className="flex flex-col items-center gap-1 rounded-xl border border-white/70 bg-white/60 px-2 py-2 text-[10px] font-bold text-slate-700 transition hover:bg-white/90 hover:text-[#2563EB]">
              <s.icon size={15} className="text-[#2563EB]" /> {s.label}
            </button>
          ))}
        </div>
      </div>
      <div>
        <div className="mb-1 text-[10px] font-bold uppercase text-slate-400">Unplaced Projects ({unplaced.length})</div>
        <div className="max-h-64 space-y-1 overflow-y-auto">
          {unplaced.map((pid: string) => {
            const p = (d.all_program_projects || []).find((x: any) => x.id === pid);
            return (
              <div key={pid} draggable onDragStart={e => e.dataTransfer.setData('text/plain', 'PROJ:' + pid)}
                className="flex cursor-grab items-center gap-1 rounded-lg border border-white/70 bg-white/60 py-1 pl-2 pr-0.5 text-[11px] font-semibold text-slate-700">
                <span className="flex-1 truncate">{pid} · {p?.name}</span>
                <RowActionMenu actions={[
                  { label: 'Add to Wave…', onClick: () => setAssignFor(pid) },
                  { label: 'Place on Lane…', onClick: () => { setPlaceFor(pid); setPlaceTrack((d.tracks || [])[0]?.id || ''); } },
                ]} />
              </div>
            );
          })}
          {unplaced.length === 0 && <div className="text-[10px] text-slate-400">All projects placed</div>}
        </div>
      </div>
    </div>
  );
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div>
          <h2 className="text-lg font-bold text-navy">Program Roadmap</h2>
          <div className="text-[11px] text-slate-500">{progName} · {startYear}–{endYear}</div>
        </div>
        <span className="flex-1" />
        <select value={programId} onChange={e => setProgramId(e.target.value)} className={cn(inputCls, 'w-auto max-w-[180px] py-1.5 text-xs')}>{d.programs.map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        <button onClick={openSettings} className="btn-glass px-3 py-1.5 text-xs font-bold" title="Configure roadmap years & length">{startYear}–{endYear} ({lengthYears} yrs)</button>
        <button onClick={() => setPaletteOpen(v => !v)} className={cn('btn-glass flex items-center gap-1 px-3 py-1.5 text-xs font-bold', paletteOpen && '!bg-blue-500/20 !text-[#2563EB]')} title="Shapes & unplaced projects">
          <Shapes size={13} /> Palette ({unplaced.length})
        </button>
        <ActionMenu actions={[
          { label: '+ Add Wave Group', icon: Waves, onClick: () => openAdd('wave') },
          { label: '+ Add Milestone', icon: Milestone, onClick: () => openAdd('milestone') },
          { label: '+ Add Go-Live', icon: Flag, onClick: () => openAdd('go_live') },
          { label: 'Link Dependency Mode', icon: Link2, active: linkMode, onClick: () => { setLinkMode(v => !v); setLinkSrc(null); } },
          { label: 'Configure Years & Length', icon: Settings2, divider: true, onClick: openSettings },
          { label: 'Manage Tracks / Swimlanes', icon: ListOrdered, onClick: () => setTracksOpen(true) },
          { label: 'Auto-Populate from Projects', icon: Sparkles, onClick: () => setPrepop(true) },
          { label: 'Copy Slide to PPT', divider: true, onClick: async () => { const h = await copyRoadmapSlide(d); toast.push('success', h === 'clipboard' ? 'Roadmap copied — Ctrl+V in PowerPoint' : 'PNG downloaded'); } },
          { label: 'Download Roadmap PNG (2×)', onClick: () => copyRoadmapSlide(d, 'download').then(() => toast.push('success', 'PNG downloaded')) },
        ]} />
      </div>
      {linkMode && (
        <div className="glass-panel flex items-center gap-2 rounded-xl px-3 py-1.5 text-[11px] font-semibold text-[#2563EB]">
          <Link2 size={13} />
          {linkSrc ? `Linking from “${(d.items || []).find((i: any) => i.id === linkSrc)?.title}” — tap target item (Esc to cancel)` : 'Tap a source item, then a target item (Esc to cancel)'}
          <button onClick={() => { setLinkMode(false); setLinkSrc(null); }} className="ml-auto rounded-full p-0.5 hover:bg-white/70"><X size={12} /></button>
        </div>
      )}
      <div className="flex items-start gap-3">
        {paletteOpen && <Card className="hidden w-[228px] shrink-0 p-3 xl:block">{palette}</Card>}
        <Card className="min-w-0 flex-1 overflow-x-auto p-0">
        <div className="relative" style={{ minWidth: left + years.length * yearW + 40 }}>
          {years.map((y, i) => <div key={y} className="absolute top-0 h-9 text-center text-xs font-bold text-white" style={{ left: left + i * yearW, width: yearW, background: '#0B2249' }}>{y}</div>)}
          {d.releases.map((r: any) => <div key={r.id} className="absolute top-9 bottom-8 border-l border-dashed border-slate-400" style={{ left: x(r.release_date) }}><span className="absolute top-0 left-1 text-[10px] font-bold text-slate-500">{r.code}</span></div>)}
          {(() => { const tx = x(d.today); return <div className="absolute top-9 bottom-8 border-l-2 border-dotted border-rose-500" style={{ left: tx }}><span className="absolute top-0 left-1 rounded bg-rose-500 px-1 text-[9px] font-bold text-white">Today</span></div>; })()}
          <svg className="pointer-events-none absolute inset-0 z-20" style={{ minWidth: left + years.length * yearW + 40, height: top + d.tracks.length * trackH + 20 }}>
            <defs><marker id="arr" markerWidth="8" markerHeight="8" refX="7" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="#2563EB" /></marker><marker id="arrR" markerWidth="8" markerHeight="8" refX="7" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="#E85D3F" /></marker></defs>
            {(d.dependencies || []).map((dep: any) => {
              const s = (d.items || []).find((i: any) => i.id === dep.source_item_id), t = (d.items || []).find((i: any) => i.id === dep.target_item_id);
              if (!s || !t) return null;
              const sTrack = d.tracks.findIndex((tr: any) => tr.id === s.track_id), tTrack = d.tracks.findIndex((tr: any) => tr.id === t.track_id);
              const sx = x(s.end_date), sy = top + sTrack * trackH + 33, tx = x(t.start_date), ty = top + tTrack * trackH + 33;
              const mx = (sx + tx) / 2;
              const col = dep.is_violation ? '#E85D3F' : '#2563EB';
              return <path key={dep.id} d={`M${sx},${sy} C${mx},${sy} ${mx},${ty} ${tx},${ty}`} fill="none" stroke={col} strokeWidth="2" strokeDasharray={dep.is_violation ? '6 4' : undefined} markerEnd={dep.is_violation ? 'url(#arrR)' : 'url(#arr)'} />;
            })}
          </svg>
          {d.tracks.map((t: any, ti: number) => (
            <div key={t.id} className="absolute flex" style={{ top: top + ti * trackH, height: trackH - 10, left: 0, right: 0 }}
              onDragOver={e => e.preventDefault()} onDrop={e => { const v = e.dataTransfer.getData('text/plain'); if (v.startsWith('PROJ:')) api('/roadmap/items/save', 'POST', { program_id: d.program_id, track_id: t.id, item_type: 'project', title: v.slice(5), project_id: v.slice(5), start_date: d.today, end_date: d.today }).then(load); }}>
              <div className="sticky left-0 z-10 flex items-center justify-center text-xs font-bold text-white" style={{ width: left, background: t.color }}>{t.name}</div>
              {(d.items || []).filter((i: any) => i.track_id === t.id).map((it: any) => {
                const bx = x(it.start_date), bw = Math.max(x(it.end_date) - bx, it.item_type === 'project' || it.item_type === 'wave' ? 60 : 26), by = top + ti * trackH + 18 + (it.lane_row || 0) * 40;
                const isPoint = it.item_type === 'milestone' || it.item_type === 'go_live';
                return (
                  <div key={it.id} className="absolute z-10" style={{ left: bx, top: by }}
                    draggable onDragStart={e => e.dataTransfer.setData('text/plain', 'ITEM:' + it.id)}
                    onClick={() => linkMode ? (linkSrc ? (linkSrc === it.id ? setLinkSrc(null) : (api('/roadmap/dependencies/save', 'POST', { program_id: d.program_id, source_item_id: linkSrc, target_item_id: it.id, dependency_type: 'FS' }).then(() => { setLinkSrc(null); setLinkMode(false); load(); toast.push('success', 'Dependency linked ✓'); }))) : setLinkSrc(it.id)) : setInsp(it)}>
                    {it.item_type === 'wave' ? (
                      <div className="rounded-xl border-2 border-dashed border-[#2563EB]/70 bg-blue-500/10 p-1.5" style={{ width: bw }}>
                        <div className="mb-1 rounded-md bg-navy px-2 py-0.5 text-[10px] font-bold text-white">{it.title}</div>
                        {(it.projects || []).map((p: any) => <div key={p.id} onClick={e => { e.stopPropagation(); dispatch({ type: 'openProject', projectId: p.id }); }} className="mb-0.5 cursor-pointer rounded bg-white/80 px-1.5 py-0.5 text-[9px] font-semibold text-slate-700">{p.id} · {p.name}</div>)}
                      </div>
                    ) : isPoint ? (
                      <div className="flex flex-col items-center">
                        <div className="h-4 w-4 rotate-45 rounded-[3px]" style={{ background: it.item_type === 'go_live' ? '#E85D3F' : '#0B2249', boxShadow: it.item_type === 'go_live' ? '0 0 10px rgba(232,93,63,0.7)' : 'none' }} />
                        <span className="mt-0.5 text-[9px] font-bold text-slate-600">{it.title}</span>
                      </div>
                    ) : (
                      <button onClick={e => { e.stopPropagation(); it.project_id && dispatch({ type: 'openProject', projectId: it.project_id }); }} className="flex h-7 items-center rounded-full px-3 text-[10px] font-bold text-white shadow" style={{ width: bw, background: t.color }}>{it.title}</button>
                    )}
                  </div>
                );
              })}
              {(d.bars || []).filter((b: any) => b.track_id === t.id && !(d.items || []).some((i: any) => i.track_id === t.id)).map((b: any) => {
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
          <div className="absolute bottom-0 flex" style={{ left, width: years.length * yearW }}>
            {years.map(y => [1, 2, 3, 4].map(q => <div key={y + '-Q' + q} className="border-l border-slate-200 text-center text-[9px] font-semibold text-slate-400" style={{ width: yearW / 4 }}>Q{q}</div>))}
          </div>
        </div>
      </Card>
      </div>
      {paletteOpen && (
        <div className="fixed inset-0 z-[90] xl:hidden">
          <div className="absolute inset-0 bg-navy/40 backdrop-blur-sm" onClick={() => setPaletteOpen(false)} />
          <div className="glass-panel absolute bottom-0 left-0 top-0 w-[264px] overflow-y-auto p-3 shadow-2xl">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-bold text-navy">Palette</span>
              <button onClick={() => setPaletteOpen(false)} aria-label="Close palette" className="flex h-6 w-6 items-center justify-center rounded-full text-slate-500 hover:bg-white/80"><X size={13} /></button>
            </div>
            {palette}
          </div>
        </div>
      )}
      {insp && (
        <Modal title={`${insp.item_type}: ${insp.title}`} onClose={() => setInsp(null)} footer={<button onClick={() => setInsp(null)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">Close</button>}>
          <div className="space-y-1 text-xs"><div><b>Track:</b> {d.tracks.find((t: any) => t.id === insp.track_id)?.name}</div><div><b>Dates:</b> {insp.start_date} → {insp.end_date}</div>{insp.project_id && <button onClick={() => { setInsp(null); dispatch({ type: 'openProject', projectId: insp.project_id }); }} className="btn-glass-primary px-3 py-1.5 text-xs font-bold">Open Project Dashboard →</button>}</div>
        </Modal>
      )}
      <div className="flex flex-wrap gap-3 text-[10px] text-slate-500"><span>◆ coral = Go-Live</span><span>◆ navy = Milestone</span><span>┆ dotted red = Today</span><span>L01_2026… = releases</span><span>blue arrow = dependency (red dashed = conflict)</span></div>
      {settingsOpen && settingsForm && (
        <Modal title="Roadmap Years & Length" onClose={() => setSettingsOpen(false)} footer={<>
          <button onClick={() => setSettingsOpen(false)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">Cancel</button>
          <button onClick={async () => { await api('/roadmap/settings', 'POST', { program_id: d.program_id, start_year: +settingsForm.start_year, length_years: +settingsForm.length_years, snap_unit: settingsForm.snap_unit }); setSettingsOpen(false); toast.push('success', 'Roadmap years saved ✓'); load(); }} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white">Save</button>
        </>}>
          <div className="grid grid-cols-2 gap-2">
            <FormField label="Start year"><select value={settingsForm.start_year} onChange={e => setSettingsForm({ ...settingsForm, start_year: +e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'}>{Array.from({ length: 16 }, (_, i) => 2020 + i).map(y => <option key={y} value={y}>{y}</option>)}</select></FormField>
            <FormField label="Length"><select value={settingsForm.length_years} onChange={e => setSettingsForm({ ...settingsForm, length_years: +e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'}>{[2, 3, 4, 5, 6, 8, 10].map(n => <option key={n} value={n}>{n} yrs</option>)}</select></FormField>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">Timeline: {settingsForm.start_year}–{+settingsForm.start_year + +settingsForm.length_years - 1}</div>
        </Modal>
      )}
      {tracksOpen && (
        <Modal title="Manage Tracks / Swimlanes" onClose={() => { setTracksOpen(false); setTrackDel(null); }} footer={<button onClick={() => { setTracksOpen(false); setTrackDel(null); }} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">Done</button>}>
          <div className="space-y-1.5">
            {(d.tracks || []).map((t: any) => (
              <div key={t.id} className="flex items-center gap-2 rounded-lg border border-white/70 bg-white/60 px-2 py-1.5">
                <span className="h-3 w-3 rounded-full" style={{ background: t.color }} />
                <span className="flex-1 text-xs font-bold text-slate-700">{t.name}</span>
                <RowActionMenu actions={[{ label: 'Delete Track', destructive: true, onClick: () => setTrackDel(t) }]} />
              </div>
            ))}
          </div>
          <div className="mt-2 flex gap-2">
            <input value={newTrack} onChange={e => setNewTrack(e.target.value)} placeholder="New swimlane name…" className={inputCls + ' flex-1 py-1.5 text-xs'} />
            <button onClick={async () => { if (!newTrack.trim()) return; await api('/roadmap/tracks/save', 'POST', { program_id: d.program_id, name: newTrack.trim(), position: (d.tracks || []).length }); setNewTrack(''); toast.push('success', 'Track added ✓'); load(); }} className="btn-glass-primary px-3 py-1.5 text-xs font-bold">+ Add</button>
          </div>
          {trackDel && (
            <ConfirmDialog title={`Delete swimlane “${trackDel.name}”?`} message="Items on this lane are not deleted." destructive confirmLabel="Delete"
              onCancel={() => setTrackDel(null)}
              onConfirm={async () => { await api('/roadmap/tracks/delete', 'POST', { id: trackDel.id }); setTrackDel(null); toast.push('success', 'Track deleted ✓'); load(); }} />
          )}
        </Modal>
      )}
      {addType && (
        <Modal title={addType === 'wave' ? 'Add Wave Group' : addType === 'milestone' ? 'Add Milestone' : 'Add Go-Live'} onClose={() => setAddType(null)} footer={<>
          <button onClick={() => setAddType(null)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">Cancel</button>
          <button onClick={saveNewItem} disabled={!newItem.title || !newItem.track_id || !newItem.start_date || (addType === 'wave' && !newItem.end_date)} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40">Add to Roadmap</button>
        </>}>
          <FormField label="Title *"><input autoFocus value={newItem.title} onChange={e => setNewItem({ ...newItem, title: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'} /></FormField>
          <div className="grid grid-cols-2 gap-2">
            <FormField label="Swimlane *"><select value={newItem.track_id} onChange={e => setNewItem({ ...newItem, track_id: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'}><option value="">—</option>{d.tracks.map((t: any) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></FormField>
            <FormField label={addType === 'wave' ? 'Start date *' : 'Date *'}><input type="date" value={newItem.start_date} onChange={e => setNewItem({ ...newItem, start_date: e.target.value, end_date: addType === 'wave' ? newItem.end_date : e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'} /></FormField>
            {addType === 'wave' && <FormField label="End date *"><input type="date" value={newItem.end_date} onChange={e => setNewItem({ ...newItem, end_date: e.target.value })} className={inputCls + ' w-full py-1.5 text-xs'} /></FormField>}
          </div>
        </Modal>
      )}
      {assignFor && (
        <Modal title={`Add ${assignFor} to Wave…`} onClose={() => setAssignFor(null)} footer={<button onClick={() => setAssignFor(null)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">Cancel</button>}>
          <div className="space-y-1.5">
            {(d.items || []).filter((i: any) => i.item_type === 'wave').map((w: any) => (
              <button key={w.id} onClick={async () => { await api('/roadmap/waves/assign-project', 'POST', { wave_item_id: w.id, project_id: assignFor, program_id: d.program_id }); setAssignFor(null); toast.push('success', `${assignFor} added to “${w.title}” ✓`); load(); }}
                className="block w-full rounded-lg border border-white/70 bg-white/60 px-3 py-2 text-left text-xs font-bold text-slate-700 hover:bg-white/90 hover:text-[#2563EB]">
                {w.title} <span className="text-slate-400">· {(w.projects || []).length} projects</span>
              </button>
            ))}
            {!(d.items || []).some((i: any) => i.item_type === 'wave') && <div className="text-xs text-slate-400">No wave groups yet — add one from the ⋮ menu.</div>}
          </div>
        </Modal>
      )}
      {placeFor && (
        <Modal title={`Place ${placeFor} on Lane…`} onClose={() => setPlaceFor(null)} footer={<>
          <button onClick={() => setPlaceFor(null)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">Cancel</button>
          <button onClick={async () => { await api('/roadmap/items/save', 'POST', { program_id: d.program_id, track_id: placeTrack, item_type: 'project', title: placeFor, project_id: placeFor, start_date: d.today, end_date: d.today }); setPlaceFor(null); toast.push('success', `${placeFor} placed on roadmap ✓`); load(); }} disabled={!placeTrack} className="rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40">Place as Individual Project</button>
        </>}>
          <FormField label="Swimlane *"><select value={placeTrack} onChange={e => setPlaceTrack(e.target.value)} className={inputCls + ' w-full py-1.5 text-xs'}><option value="">—</option>{d.tracks.map((t: any) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></FormField>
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
