import { useEffect, useMemo, useState } from 'react';
import { Clock3, Trash2 } from 'lucide-react';
import { useHub } from '../../store/HubContext';
import { api } from '../../lib/api';
import type { TimeEntry } from '../../types';
import { Avatar, Card, inputCls } from '../ui';
import { cn, formatDate, todayMidnight, weekStartISO, toISODate } from '../../utils';

function hoursThisWeek(entries: TimeEntry[]): number {
  const monday = weekStartISO(toISODate(todayMidnight()));
  return entries.filter((e) => e.date >= monday).reduce((s, e) => s + e.hours, 0);
}

function HoursByWeek({ entries }: { entries: TimeEntry[] }) {
  const weeks = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of entries) {
      const w = weekStartISO(e.date);
      map.set(w, (map.get(w) ?? 0) + e.hours);
    }
    const keys = Array.from(map.keys()).sort().slice(-8);
    return keys.map((k) => ({ label: formatDate(k), hours: map.get(k) ?? 0 }));
  }, [entries]);
  const max = Math.max(1, ...weeks.map((w) => w.hours));
  return (
    <div>
      <div className="flex h-36 items-end gap-2.5">
        {weeks.map((w, idx) => (
          <div key={idx} className="flex flex-1 flex-col items-center gap-1.5">
            <span className="tabular text-[10px] font-bold text-slate-400">{w.hours}h</span>
            <div
              className="w-full max-w-[40px] rounded-t-md bg-navy/80 transition-all hover:bg-navy"
              style={{ height: `${Math.max((w.hours / max) * 100, 3)}%`, minHeight: 5 }}
              title={`${w.label}: ${w.hours}h`}
            />
            <span className="tabular text-[9px] font-semibold uppercase text-slate-400">{w.label.slice(0, 6)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function HoursByInitiative({ entries }: { entries: TimeEntry[] }) {
  const { initiativeById } = useHub();
  const rows = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of entries) map.set(e.initiativeId, (map.get(e.initiativeId) ?? 0) + e.hours);
    return Array.from(map.entries())
      .map(([id, hours]) => ({ initiative: initiativeById(id), hours }))
      .filter((r) => r.initiative)
      .sort((a, b) => b.hours - a.hours);
  }, [entries, initiativeById]);
  const max = Math.max(1, ...rows.map((r) => r.hours));
  return (
    <div className="space-y-2.5">
      {rows.map((r) => (
        <div key={r.initiative!.id}>
          <div className="mb-1 flex items-center justify-between text-xs">
            <span className="truncate font-semibold text-slate-600">
              <span className="tabular mr-1.5 text-[10px] font-bold text-slate-400">{r.initiative!.code}</span>
              {r.initiative!.name}
            </span>
            <span className="tabular font-bold text-navy">{r.hours}h</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-champagne" style={{ width: `${(r.hours / max) * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function WeekGrid() {
  const { state } = useHub();
  const [entries, setEntries] = useState<TimeEntry[]>([]);
  const [projects, setProjects] = useState<any[]>([]);
  useEffect(() => {
    api<any>('/timereport').then(d => setEntries((d.entries || []).map((e: any) => ({ id: e.id, initiativeId: e.project_id, milestoneId: null, user: e.owner, date: e.day || e.week, hours: e.hours, note: e.note || '' })))).catch(() => {});
    api<any>('/program').then(d => setProjects(d.projects || [])).catch(() => {});
  }, []);
  const [weekOff, setWeekOff] = useState(0);
  const [newRow, setNewRow] = useState('');
  const [saveMsg, setSaveMsg] = useState('');
  const now = new Date();
  const monday = new Date(now); monday.setDate(now.getDate() - ((now.getDay() + 6) % 7) + weekOff * 7);
  const days: string[] = [];
  for (let d = 0; d < 7; d++) { const x = new Date(monday); x.setDate(monday.getDate() + d); days.push(x.toISOString().slice(0, 10)); }
  const todayISO = now.toISOString().slice(0, 10);
  const fmt = (h: number) => { const m = Math.round(h * 60); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };
  const cellHours = (pid: string, day: string) =>
    entries.filter((e) => e.initiativeId === pid && e.date === day).reduce((s, e) => s + e.hours, 0);
  const rowIds = Array.from(new Set([...entries.map((e) => e.initiativeId), ...(newRow ? [newRow] : [])]));
  const dayTot = days.map((d) => entries.filter((e) => e.date === d || (!e.date && e.date !== d && false)).reduce((s, e) => s + e.hours, 0));
  const grand = dayTot.reduce((s, h) => s + h, 0);
  const save = async (pid: string, day: string, raw: string) => {
    const v = parseFloat(raw.replace(',', '.'));
    for (const e of entries.filter((e) => e.initiativeId === pid && e.date === day)) {
      await api('/timereport/delete', 'POST', { id: e.id }).catch(() => {});
    }
    if (raw.trim() && !Number.isNaN(v) && v > 0) {
      const monday = days[0];
      await api('/timereport/add', 'POST', { deliverable_id: '', owner: 'A. Reinhart', hours: v, week: monday, project_id: pid, day, note: '' }).catch(() => {});
    }
    const d = await api<any>('/timereport').catch((e) => { setSaveMsg('Entry failed: ' + e); return null; });
    if (d) setEntries((d.entries || []).map((e: any) => ({ id: e.id, initiativeId: e.project_id, milestoneId: null, user: e.owner, date: e.day || e.week, hours: e.hours, note: e.note || '' })));
  };
  return (
    <Card className="overflow-x-auto p-0">
      <div className="flex items-center gap-2 border-b border-slate-200 px-4 py-2 flex-wrap">
        {['Timesheet', 'Pending approval', 'Unsubmitted', 'Approved'].map((s, i) => (
          <span key={s} className={cn('rounded-full px-2.5 py-1 text-[11px] font-semibold', i === 0 ? 'bg-navy text-white' : 'border border-slate-200 text-slate-500')}>{s}</span>
        ))}
        <span className="flex-1" />
        <span className="text-[11px] font-semibold text-emerald-400">{saveMsg}</span>
        <button className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600" onClick={async () => { try { await api('/timereport/weekstatus', 'POST', { owner: 'A. Reinhart', week: days[0], status: 'draft' }); setSaveMsg('Saved ✓'); } catch (e) { setSaveMsg('Save failed: ' + e); } }}>Save</button>
        <button className="rounded-md bg-navy px-2.5 py-1 text-xs font-semibold text-white" onClick={async () => { try { await api('/timereport/weekstatus', 'POST', { owner: 'A. Reinhart', week: days[0], status: 'submitted' }); setSaveMsg('Submitted for approval ✓'); } catch (e) { setSaveMsg('Submit failed: ' + e); } }}>Submit week for approval</button>
        <button className="rounded-md border border-slate-200 px-2 py-1 text-xs" onClick={() => setWeekOff(weekOff - 1)}>←</button>
        <span className="text-xs font-semibold text-navy tabular">
          {days[0]} – {days[6]}
        </span>
        <button className="rounded-md border border-slate-200 px-2 py-1 text-xs" onClick={() => setWeekOff(weekOff + 1)}>→</button>
        <span className="flex-1" />
        <select value={newRow} onChange={(e) => setNewRow(e.target.value)} className={cn(inputCls, 'py-1 text-xs w-auto')}>
          <option value="">+ Add project row…</option>
          {projects.map((i) => (
            <option key={i.id} value={i.id}>{i.id} · {i.name}</option>
          ))}
        </select>
      </div>
      <table className="w-full min-w-[860px] border-collapse text-xs">
        <thead>
          <tr className="border-b border-slate-200 text-left text-[10px] uppercase tracking-wide text-slate-400">
            <th className="px-4 py-2">Project</th>
            {days.map((d) => (
              <th key={d} className={cn('px-2 py-2 text-center tabular', d === todayISO && 'text-navy font-bold')}>
                {new Date(d + 'T12:00').toLocaleDateString('en-GB', { weekday: 'short' })} {d.slice(8)}
              </th>
            ))}
            <th className="px-4 py-2 text-right">Total</th><th className="px-2 py-2"></th>
          </tr>
        </thead>
        <tbody>
          {rowIds.map((pid) => {
            const init = projects.find((i) => i.id === pid) || state.initiatives.find((i) => i.id === pid);
            return (
              <tr key={pid} className="border-b border-slate-100">
                <td className="px-4 py-2">
                  <div className="font-bold text-navy">{init?.name ?? pid}</div>
                  <div className="text-[10px] text-slate-400">{init?.id ?? init?.code}</div>
                </td>
                {days.map((d) => (
                  <td key={d} className="px-1 py-1 text-center">
                    <input
                      defaultValue={cellHours(pid, d) ? fmt(cellHours(pid, d)) : ''}
                      key={pid + d + cellHours(pid, d)}
                      inputMode="decimal"
                      placeholder="·"
                      onBlur={(e) => save(pid, d, e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                      className="w-12 rounded border border-transparent bg-transparent text-center tabular hover:border-slate-300 focus:border-champagne focus:bg-white outline-none"
                    />
                  </td>
                ))}
                <td className="px-4 py-2 text-right font-bold text-navy tabular">
                  {fmt(days.reduce((s, d) => s + cellHours(pid, d), 0))}
                </td>
                <td className="px-2 py-2 text-right">
                  <button title="Delete row" className="rounded border border-slate-200 px-1.5 py-0.5 text-[10px] text-slate-400 hover:border-rose-400 hover:text-rose-500"
                    onClick={async () => {
                      for (const e of entries.filter((e) => e.initiativeId === pid && days.includes(e.date))) {
                        await api('/timereport/delete', 'POST', { id: e.id }).catch(() => {});
                      }
                      const d2 = await api<any>('/timereport').catch(() => null);
                      if (d2) setEntries((d2.entries || []).map((e: any) => ({ id: e.id, initiativeId: e.project_id, milestoneId: null, user: e.owner, date: e.day || e.week, hours: e.hours, note: e.note || '' })));
                      setSaveMsg('Row deleted ✓');
                    }}>✕</button>
                </td>
              </tr>
            );
          })}
          <tr className="bg-slate-50 font-bold text-navy">
            <td className="px-4 py-2">Total</td>
            {dayTot.map((h, i) => <td key={i} className="px-1 py-2 text-center tabular">{fmt(h)}</td>)}
            <td className="px-4 py-2 text-right tabular">{fmt(grand)}</td><td />
          </tr>
        </tbody>
      </table>
    </Card>
  );
}

function ReportsOverview() {
  const [reps, setReps] = useState<any[] | null>(null);
  useEffect(() => { api<any[]>('/timereports').then(setReps).catch(() => {}); }, []);
  if (!reps) return null;
  return (
    <Card className="mb-4 overflow-x-auto p-0">
      <div className="border-b border-slate-200 px-4 py-2 text-sm font-bold text-navy">Time Reports {reps.filter(r => r.status === 'draft').length > 0 && <span className="ml-1 rounded-full bg-amber-100 px-1.5 text-[10px] text-amber-800">{reps.filter(r => r.status === 'draft').length}</span>}</div>
      <table className="w-full min-w-[700px] text-xs">
        <thead><tr className="border-b border-slate-200 text-left text-[10px] uppercase text-slate-400">
          <th className="px-3 py-2">Period</th><th className="px-3 py-2">ID</th><th className="px-3 py-2">Worker</th><th className="px-3 py-2">Contract</th><th className="px-3 py-2">Status</th>
        </tr></thead>
        <tbody>{reps.map(r => (
          <tr key={r.id} className="border-b border-slate-100">
            <td className="px-3 py-2 tabular">{r.period_start?.slice(0, 7)}</td>
            <td className="px-3 py-2">{r.id}</td><td className="px-3 py-2">{r.owner}</td><td className="px-3 py-2">{r.project_name}</td>
            <td className="px-3 py-2">{r.status === 'approved'
              ? <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">Approved</span>
              : <span className="rounded-full border border-amber-400 bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">Draft</span>}</td>
          </tr>))}</tbody>
      </table>
    </Card>
  );
}

export default function TimeView() {
  const { state, dispatch, initiativeById } = useHub();
  const q = state.filters.search.trim().toLowerCase();
  const entries = state.timeEntries.filter((e) => {
    if (!q) return true;
    const init = initiativeById(e.initiativeId);
    const milestone = init?.milestones.find((m) => m.id === e.milestoneId);
    return (
      init?.name.toLowerCase().includes(q) ||
      init?.code.toLowerCase().includes(q) ||
      e.user.toLowerCase().includes(q) ||
      e.note.toLowerCase().includes(q) ||
      (milestone?.title.toLowerCase().includes(q) ?? false)
    );
  });
  const sorted = [...entries].sort((a, b) => b.date.localeCompare(a.date));
  const total = entries.reduce((s, e) => s + e.hours, 0);
  const thisWeek = hoursThisWeek(entries);
  const thisMonth = entries
    .filter((e) => e.date.slice(0, 7) === toISODate(todayMidnight()).slice(0, 7))
    .reduce((s, e) => s + e.hours, 0);

  const kpis = [
    { label: 'Total Hours Logged', value: `${total.toFixed(1)}h` },
    { label: 'This Week', value: `${thisWeek.toFixed(1)}h` },
    { label: 'This Month', value: `${thisMonth.toFixed(1)}h` },
    { label: 'Entries', value: String(entries.length) },
  ];

  return (
    <div className="mt-5">
      <div className="mb-4">
        <h1 className="text-lg font-bold text-navy">Time Reporting</h1>
        <p className="text-xs text-slate-400">Hours logged against initiatives and milestones · use the search bar to filter</p>
      </div>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {kpis.map((k) => (
          <Card key={k.label} className="p-4">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{k.label}</div>
            <div className="tabular mt-1 text-[26px] font-extrabold leading-none text-navy">{k.value}</div>
          </Card>
        ))}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <div className="text-sm font-bold text-navy">Hours by Week</div>
          <div className="mt-0.5 text-xs text-slate-400">Last 8 weeks</div>
          <div className="mt-4">
            <HoursByWeek entries={entries} />
          </div>
        </Card>
        <Card className="p-5">
          <div className="text-sm font-bold text-navy">Hours by Initiative</div>
          <div className="mt-0.5 text-xs text-slate-400">Where effort is concentrated</div>
          <div className="mt-4">
            <HoursByInitiative entries={entries} />
          </div>
        </Card>
      </div>

      <div className="mt-4">
        <ReportsOverview />
      <WeekGrid />
      </div>

      <Card className="mt-4 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] border-collapse text-left">
            <thead>
              <tr className="border-b border-line bg-slate-50/60">
                {['Date', 'Initiative', 'Milestone', 'User', 'Hours', 'Note', ''].map((h, idx) => (
                  <th key={idx} className="px-4 py-2.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sorted.map((e) => {
                const init = initiativeById(e.initiativeId);
                const milestone = init?.milestones.find((m) => m.id === e.milestoneId);
                return (
                  <tr key={e.id} className="border-b border-line last:border-0 hover:bg-slate-50/80">
                    <td className="tabular whitespace-nowrap px-4 py-2.5 text-xs font-semibold text-slate-600">{formatDate(e.date)}</td>
                    <td className="max-w-[220px] px-4 py-2.5">
                      {init ? (
                        <button
                          onClick={() => dispatch({ type: 'select', id: init.id })}
                          className="truncate text-left text-xs font-semibold text-navy hover:underline"
                        >
                          <span className="tabular mr-1 text-[10px] font-bold text-slate-400">{init.code}</span>
                          {init.name}
                        </button>
                      ) : (
                        <span className="text-xs italic text-slate-400">—</span>
                      )}
                    </td>
                    <td className="max-w-[200px] truncate px-4 py-2.5 text-xs text-slate-500">{milestone?.title ?? '—'}</td>
                    <td className="px-4 py-2.5">
                      <span className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
                        <Avatar name={e.user} size={20} />
                        {e.user}
                      </span>
                    </td>
                    <td className="tabular px-4 py-2.5 text-xs font-bold text-navy">{e.hours}h</td>
                    <td className="max-w-[260px] truncate px-4 py-2.5 text-xs text-slate-500">{e.note}</td>
                    <td className="px-4 py-2.5">
                      <button
                        onClick={() => dispatch({ type: 'deleteTimeEntry', id: e.id })}
                        className="rounded p-1 text-slate-300 hover:bg-[#FEE2E2] hover:text-[#991B1B]"
                        title="Delete entry"
                      >
                        <Trash2 size={13} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {sorted.length === 0 && (
          <div className="px-6 py-12 text-center">
            <Clock3 size={20} className="mx-auto text-slate-300" />
            <div className="mt-2 text-sm font-semibold text-slate-500">No time entries match</div>
          </div>
        )}
      </Card>
    </div>
  );
}
