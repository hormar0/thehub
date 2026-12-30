import { useCallback, useEffect, useState } from 'react';
import { Clock3, FileText, HardDrive } from 'lucide-react';
import { api } from '../../lib/api';
import { ActionMenu } from '../RowActionMenu';
import { Card, EmptyState, ErrorState, LoadingState } from '../ui';

type HubFile = { filename: string; size: number; modified_at: string };

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function FilesView() {
  const [files, setFiles] = useState<HubFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const payload = await api<{ files: HubFile[] }>('/files');
      setFiles(payload.files || []);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  return (
    <div className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-extrabold text-navy">Hub Files</h2>
          <p className="text-[11px] text-slate-500">Exports, reports, and backups in your configured Hub export directory, normally Download/thehub.</p>
        </div>
        <ActionMenu label="Hub Files actions" actions={[{ label: 'Refresh files', onClick: () => load() }]} />
      </div>
      <Card className="flex items-start gap-3 border-blue-200/60 bg-blue-500/5 p-4">
        <HardDrive className="mt-0.5 shrink-0 text-blue-600" size={18} aria-hidden="true" />
        <div className="text-[11px] leading-5 text-slate-600"><strong className="text-navy">Metadata only.</strong> This catalog shows filenames, sizes, and timestamps. It never exposes file contents, credentials, or database snapshots.</div>
      </Card>
      {error && <ErrorState message={error} />}
      {loading ? <LoadingState label="Loading Hub Files…" /> : files.length === 0 && !error ? <EmptyState>No Hub-generated files yet. Exports and backups will appear here.</EmptyState> : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {files.map(file => (
            <Card key={file.filename} className="flex min-w-0 items-start gap-3 p-4">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 to-blue-700 text-white"><FileText size={19} aria-hidden="true" /></span>
              <div className="min-w-0 flex-1">
                <div className="break-all text-sm font-bold text-navy">{file.filename}</div>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-500"><span>{formatSize(file.size)}</span><span className="flex items-center gap-1"><Clock3 size={11} aria-hidden="true" />{new Date(file.modified_at).toLocaleString()}</span></div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
