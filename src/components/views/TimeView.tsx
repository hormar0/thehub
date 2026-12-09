import { useMemo, useState } from 'react';
import { Clock3, Plus, Trash2 } from 'lucide-react';
import { useHub } from '../../store/HubContext';
import type { TimeEntry } from '../../types';
import { Avatar, Card, Field, inputCls } from '../ui';
import { cn, daysFromNow, formatDate, todayMidnight, uid, weekStartISO, toISODate } from '../../utils';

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

function LogTimeForm() {
  const { state, dispatch } = useHub();
  const [initiativeId, setInitiativeId] = useState(state.initiatives[0]?.id ?? '');
  const [milestoneId, setMilestoneId] = useState<string>('none');
  const [user, setUser] = useState('Ava Reynolds');
  const [date, setDate] = useState(daysFromNow(0));
  const [hours, setHours] = useState('4');
  const [note, setNote] = useState('');

  const initiative = state.initiatives.find((i) => i.id === initiativeId);

  const submit = () => {
    const h = parseFloat(hours);
    if (!initiative || !date || Number.isNaN(h) || h <= 0 || h > 24) return;
    dispatch({
      type: 'addTimeEntry',
      entry: {
        id: uid('t'),
        initiativeId,
        milestoneId: milestoneId === 'none' ? null : milestoneId,
        user,
        date,
        hours: h,
        note: note.trim(),
      },
    });
    setNote('');
    setHours('4');
  };

  return (
    <Card className="p-4">
      <div className="mb-3 text-sm font-bold text-navy">Log Time</div>
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-6">
        <div className="col-span-2">
          <Field label="Initiative">
            <select value={initiativeId} onChange={(e) => { setInitiativeId(e.target.value); setMilestoneId('none'); }} className={cn(inputCls, 'py-1.5 text-xs')}>
              {state.initiatives.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.code} · {i.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div>
          <Field label="Milestone (optional)">
            <select value={milestoneId} onChange={(e) => setMilestoneId(e.target.value)} className={cn(inputCls, 'py-1.5 text-xs')}>
              <option value="none">— None —</option>
              {(initiative?.milestones ?? []).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div>
          <Field label="User">
            <select value={user} onChange={(e) => setUser(e.target.value)} className={cn(inputCls, 'py-1.5 text-xs')}>
              {Array.from(new Set(state.initiatives.map((i) => i.owner))).map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          </Field>
        </div>
        <div>
          <Field label="Date">
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={cn(inputCls, 'tabular py-1.5 text-xs')} />
          </Field>
        </div>
        <div>
          <Field label="Hours">
            <input type="number" min="0.25" max="24" step="0.25" value={hours} onChange={(e) => setHours(e.target.value)} className={cn(inputCls, 'tabular py-1.5 text-xs')} />
          </Field>
        </div>
      </div>
      <div className="mt-2.5 flex items-center gap-2">
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && submit()}
          placeholder="What was done?…"
          className={cn(inputCls, 'py-1.5 text-xs')}
        />
        <button
          onClick={submit}
          className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-navy px-3 py-1.5 text-xs font-semibold text-white hover:bg-navy-deep"
        >
          <Plus size={13} strokeWidth={2.5} /> Log
        </button>
      </div>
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
        <LogTimeForm />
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
