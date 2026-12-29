import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MoreVertical } from 'lucide-react';
import { cn } from '../utils';

export interface RowAction {
  id?: string;
  label: string;
  icon?: React.ElementType;
  onClick: () => void;
  destructive?: boolean;
  divider?: boolean;
  disabled?: boolean;
  active?: boolean;
}

export default function RowActionMenu({ actions, label = 'Row actions' }: { actions: RowAction[]; label?: string }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const actionsRef = useRef(actions);
  actionsRef.current = actions;

  useEffect(() => {
    if (!open) return;
    const updatePosition = () => {
      const rect = buttonRef.current?.getBoundingClientRect();
      if (!rect) return;
      const width = 208;
      const height = Math.min(360, Math.max(48, actionsRef.current.filter(action => action.label).length * 38 + 12));
      const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8));
      const top = rect.bottom + height + 6 <= window.innerHeight ? rect.bottom + 6 : Math.max(8, rect.top - height - 6);
      setPos({ top, left });
    };
    const close = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (!menuRef.current?.contains(target) && !buttonRef.current?.contains(target)) setOpen(false);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    const closeOnMove = () => setOpen(false);
    updatePosition();
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', key);
    window.addEventListener('scroll', closeOnMove, true);
    window.addEventListener('resize', closeOnMove);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', key);
      window.removeEventListener('scroll', closeOnMove, true);
      window.removeEventListener('resize', closeOnMove);
    };
  }, [open]);

  return (
    <>
      <button type="button" ref={buttonRef} aria-label={label} aria-haspopup="menu" aria-expanded={open}
        onClick={event => { event.stopPropagation(); setOpen(current => !current); }}
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-500 transition hover:bg-white/80 hover:text-slate-900">
        <MoreVertical className="h-4 w-4" />
      </button>
      {open && pos && createPortal(
        <div ref={menuRef} role="menu" aria-label={label} className="menu-surface fixed z-[110] min-w-[208px] rounded-2xl border p-1.5 shadow-2xl" style={{ top: pos.top, left: pos.left }}>
          {actions.filter(action => action.label).map(action => (
            <div key={action.id || action.label}>
              {action.divider && <div role="separator" className="my-1 border-t border-slate-200/70" />}
              <button type="button" role="menuitem" disabled={action.disabled} onClick={event => { event.stopPropagation(); setOpen(false); action.onClick(); }}
                className={cn('flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium transition hover:bg-blue-500/10 hover:text-blue-700 disabled:opacity-40', action.destructive && 'text-rose-600 hover:bg-rose-500/10 hover:text-rose-700', action.active && 'bg-blue-500/10 text-blue-700')}>
                {action.icon && <action.icon size={15} aria-hidden="true" />}{action.label}
              </button>
            </div>
          ))}
        </div>,
        document.body,
      )}
    </>
  );
}

export { default as ActionMenu } from './RowActionMenu';
