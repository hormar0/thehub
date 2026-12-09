import { useEffect, useState } from 'react';
import { Bug, Check, Copy, Download, FileText, Trash2, X } from 'lucide-react';
import { useHub } from '../store/HubContext';
import { clearErrorLog, getErrorLog, subscribeErrorLog, type ErrorLogEntry } from '../lib/errorLog';
import { cn, formatTimestamp } from '../utils';

const SOURCE_COLORS: Record<string, string> = {
  window: '#991B1B',
  unhandledrejection: '#991B1B',
  errorboundary: '#92400E',
  storage: '#1E40AF',
  manual: '#334155',
};

function EntryRow({ entry, expanded, onToggle }: { entry: ErrorLogEntry; expanded: boolean; onToggle: () => void }) {
  return (
    <div className="border-b border-line last:border-0">
      <button onClick={onToggle} className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-slate-50/80">
        <span
          className="mt-1 inline-block h-2 w-2 shrink-0 rounded-full"
          style={{ backgroundColor: SOURCE_COLORS[entry.source] ?? '#334155' }}
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-semibold text-navy">{entry.message}</span>
          <span className="tabular mt-0.5 block text-[11px] text-slate-400">
            {formatTimestamp(entry.timestamp)} · {entry.source} · v{entry.appVersion} ({entry.mode})
          </span>
        </span>
        <span className="tabular shrink-0 text-[10px] font-bold text-slate-300">{expanded ? '▲' : '▼'}</span>
      </button>
      {expanded && (
        <div className="px-4 pb-3 pl-9">
          {entry.stack && (
            <pre className="max-h-40 overflow-auto rounded-lg border border-line bg-slate-50 p-2.5 text-[10px] leading-relaxed text-slate-600">
              {entry.stack}
            </pre>
          )}
          {entry.componentStack && (
            <pre className="mt-2 max-h-32 overflow-auto rounded-lg border border-line bg-slate-50 p-2.5 text-[10px] leading-relaxed text-slate-500">
              {entry.componentStack}
            </pre>
          )}
          <div className="tabular mt-1.5 truncate text-[10px] text-slate-400">{entry.userAgent}</div>
        </div>
      )}
    </div>
  );
}

export default function ErrorLogModal() {
  const { state, dispatch } = useHub();
  const [entries, setEntries] = useState<ErrorLogEntry[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!state.errorLogOpen) return;
    const refresh = () => setEntries(getErrorLog());
    refresh();
    return subscribeErrorLog(refresh);
  }, [state.errorLogOpen]);

  if (!state.errorLogOpen) return null;

  const exportJson = () => JSON.stringify(entries, null, 2);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(exportJson());
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable */
    }
  };

  const download = () => {
    const blob = new Blob([exportJson()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `the-hub-error-log-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-navy/40 backdrop-blur-[1px]" onClick={() => dispatch({ type: 'closeErrorLog' })} />
      <div className="relative flex max-h-[85vh] w-[720px] max-w-full flex-col overflow-hidden rounded-2xl border border-line bg-card shadow-hover">
        <div className="flex items-center gap-2 border-b border-line px-5 py-4">
          <Bug size={17} className="text-[#991B1B]" />
          <h2 className="text-base font-bold text-navy">Error Log</h2>
          <span className="tabular rounded-full bg-navy px-2 py-0.5 text-[10px] font-bold text-white">{entries.length}</span>
          <div className="ml-auto flex items-center gap-1.5">
            <button
              onClick={copy}
              className="inline-flex items-center gap-1 rounded-lg border border-line bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
            >
              {copied ? <Check size={12} className="text-[#065F46]" /> : <Copy size={12} />}
              {copied ? 'Copied' : 'Copy JSON'}
            </button>
            <button
              onClick={download}
              disabled={entries.length === 0}
              className="inline-flex items-center gap-1 rounded-lg border border-line bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40"
            >
              <Download size={12} /> Download
            </button>
            <button
              onClick={() => { clearErrorLog(); setExpandedId(null); }}
              disabled={entries.length === 0}
              className="inline-flex items-center gap-1 rounded-lg border border-line bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#991B1B] hover:bg-[#FEE2E2] disabled:opacity-40"
            >
              <Trash2 size={12} /> Clear
            </button>
            <button
              onClick={() => dispatch({ type: 'closeErrorLog' })}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-navy"
            >
              <X size={17} />
            </button>
          </div>
        </div>

        <div className={cn('flex-1 overflow-y-auto', entries.length === 0 && 'flex items-center justify-center')}>
          {entries.length === 0 ? (
            <div className="p-10 text-center">
              <FileText size={22} className="mx-auto text-slate-300" />
              <div className="mt-2 text-sm font-semibold text-slate-500">No errors logged</div>
              <div className="mt-1 text-xs text-slate-400">Window errors, unhandled promise rejections and render crashes are captured here automatically.</div>
            </div>
          ) : (
            entries.map((e) => (
              <EntryRow
                key={e.id}
                entry={e}
                expanded={expandedId === e.id}
                onToggle={() => setExpandedId(expandedId === e.id ? null : e.id)}
              />
            ))
          )}
        </div>
      </div>
    </div>
  );
}
