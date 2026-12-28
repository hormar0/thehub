import { useEffect, useRef, useState, createContext, useContext, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../utils';
import { inputCls } from './ui';

/* ---------- Modal ---------- */
export function Modal({ title, subtitle, onClose, children, footer, wide }: {
  title: string; subtitle?: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode; wide?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  // focus first input exactly once on mount (Modal is conditionally mounted by parents)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCloseRef.current(); };
    document.addEventListener('keydown', onKey);
    const inp = ref.current?.querySelector('input,select,textarea') as HTMLElement | null;
    inp?.focus();
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4" onClick={onClose}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby="dlg-title"
        className={cn('flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-[26px] border border-white/90 shadow-2xl', wide ? 'max-w-2xl' : 'max-w-md')}
        style={{ background: 'rgba(255,255,255,0.94)', backdropFilter: 'blur(24px)', WebkitBackdropFilter: 'blur(24px)' }}
        onClick={e => e.stopPropagation()}>
        <div className="flex shrink-0 items-start border-b border-slate-100 px-5 py-3.5">
          <div>
            <div id="dlg-title" className="text-sm font-bold text-navy">{title}</div>
            {subtitle && <div className="text-[11px] text-slate-400">{subtitle}</div>}
          </div>
          <span className="flex-1" />
          <button onClick={onClose} aria-label="Close" className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600">✕</button>
        </div>
        <div className="flex-1 overflow-y-auto p-5">{children}</div>
        {footer && <div className="flex shrink-0 justify-end gap-2 border-t border-slate-100 px-5 py-3">{footer}</div>}
      </div>
    </div>, document.body
  );
}

/* ---------- ConfirmDialog ---------- */
export function ConfirmDialog({ title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', destructive, onConfirm, onCancel }: {
  title: string; message: string; confirmLabel?: string; cancelLabel?: string; destructive?: boolean; onConfirm: () => void; onCancel: () => void;
}) {
  return (
    <Modal title={title} onClose={onCancel} footer={
      <>
        <button onClick={onCancel} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">{cancelLabel}</button>
        <button onClick={onConfirm} className={cn('rounded-lg px-3 py-1.5 text-xs font-semibold text-white', destructive ? 'bg-rose-600 hover:bg-rose-700' : 'bg-navy hover:bg-navy-deep')}>{confirmLabel}</button>
      </>
    }>
      <div className="text-xs text-slate-600">{message}</div>
    </Modal>
  );
}

/* ---------- Toast ---------- */
type Toast = { id: number; kind: 'success' | 'error' | 'info'; text: string };
const ToastCtx = createContext<{ push: (kind: Toast['kind'], text: string) => void }>({ push: () => {} });
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((kind: Toast['kind'], text: string) => {
    const id = Date.now() + Math.random();
    setToasts(ts => [...ts, { id, kind, text }]);
    setTimeout(() => setToasts(ts => ts.filter(t => t.id !== id)), 4000);
  }, []);
  return (
    <ToastCtx.Provider value={{ push }}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[60] space-y-2">
        {toasts.map(t => (
          <div key={t.id} className={cn('pointer-events-auto rounded-lg border px-3 py-2 text-xs font-semibold shadow-lg',
            t.kind === 'success' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : t.kind === 'error' ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-blue-200 bg-blue-50 text-blue-700')}>
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function FormField({ label, children, error }: { label: string; children: React.ReactNode; error?: string }) {
  return (
    <label className="mb-2 block">
      <span className="text-[11px] font-semibold text-slate-500">{label}</span>
      {children}
      {error && <span className="mt-0.5 block text-[11px] font-semibold text-rose-600">{error}</span>}
    </label>
  );
}
export { inputCls };
