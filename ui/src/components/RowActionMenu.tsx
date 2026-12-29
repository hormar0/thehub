import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MoreVertical } from 'lucide-react';
import { cn } from '../utils';

export interface RowAction { label: string; icon?: React.ElementType; onClick: () => void; destructive?: boolean; divider?: boolean; disabled?: boolean; active?: boolean }

export default function RowActionMenu({ actions }: { actions: RowAction[] }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const r = btnRef.current?.getBoundingClientRect();
    if (r) {
      let top = r.bottom + 6, left = r.right - 196;
      if (top + 320 > window.innerHeight) top = Math.max(8, r.top - 300);
      left = Math.max(8, Math.min(left, window.innerWidth - 204));
      setPos({ top, left });
    }
    const close = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest('[data-rowmenu]')) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', key);
    window.addEventListener('scroll', () => setOpen(false), true);
    window.addEventListener('resize', () => setOpen(false));
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', key); };
  }, [open]);
  return (
    <>
      <button ref={btnRef} aria-label="Row actions" aria-haspopup="menu" aria-expanded={open}
        onClick={(e) => { e.stopPropagation(); setOpen(!open); }}
        className="flex h-8 w-8 items-center justify-center rounded-full text-slate-500 transition hover:bg-white/80 hover:text-slate-900">
        <MoreVertical className="h-4 w-4" />
      </button>
      {open && pos && createPortal(
        <div data-rowmenu className="fixed z-[110] min-w-[196px] rounded-2xl border border-white/95 p-1.5 shadow-2xl"
          style={{ top: pos.top, left: pos.left, background: 'rgba(255,255,255,0.94)', backdropFilter: 'blur(28px) saturate(180%)', WebkitBackdropFilter: 'blur(28px) saturate(180%)' }}>
          {actions.map((a, i) => (
            <div key={i}>
              {a.divider && <div className="my-1 border-t border-slate-200/70" />}
              <button disabled={a.disabled} onClick={(e) => { e.stopPropagation(); setOpen(false); a.onClick(); }}
                className={cn('flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium transition hover:bg-blue-500/10 hover:text-[#2563EB] disabled:opacity-40', a.destructive && 'text-rose-600 hover:bg-rose-500/10 hover:text-rose-600', a.active && 'bg-blue-500/10 text-[#2563EB]')}>
                {a.icon && <a.icon size={15} />}{a.label}
              </button>
            </div>
          ))}
        </div>, document.body)}
    </>
  );
}

export { default as ActionMenu } from './RowActionMenu';
