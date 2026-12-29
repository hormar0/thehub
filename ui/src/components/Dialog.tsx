import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../utils';
import { inputCls } from './ui';
import { EXPORT_SAVED_EVENT } from '../lib/fileExport';

export function Modal({ title, subtitle, onClose, children, footer, wide }: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const titleId = useId();
  const subtitleId = useId();
  onCloseRef.current = onClose;

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const dialog = ref.current;
    const focusable = () => Array.from(dialog?.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])') || []).filter(element => element.offsetParent !== null);
    const first = dialog?.querySelector<HTMLElement>('[autofocus]') || focusable()[0] || dialog;
    first?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = focusable();
      if (!items.length) {
        event.preventDefault();
        dialog?.focus();
        return;
      }
      const firstItem = items[0];
      const lastItem = items[items.length - 1];
      if (event.shiftKey && document.activeElement === firstItem) {
        event.preventDefault();
        lastItem.focus();
      } else if (!event.shiftKey && document.activeElement === lastItem) {
        event.preventDefault();
        firstItem.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      previous?.focus();
    };
  }, []);

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-3 sm:p-4" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={subtitle ? subtitleId : undefined}
        tabIndex={-1}
        className={cn('modal-surface flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-2xl border shadow-2xl outline-none', wide ? 'max-w-3xl' : 'max-w-md')}
        onMouseDown={event => event.stopPropagation()}
      >
        <div className="sticky top-0 z-10 flex shrink-0 items-start gap-3 border-b border-slate-200/80 bg-inherit px-5 py-3.5">
          <div className="min-w-0 flex-1">
            <div id={titleId} className="text-sm font-bold text-navy">{title}</div>
            {subtitle && <div id={subtitleId} className="mt-0.5 text-[11px] text-slate-500">{subtitle}</div>}
          </div>
          <button type="button" onClick={onClose} aria-label={`Close ${title}`} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800">✕</button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5">{children}</div>
        {footer && <div className="sticky bottom-0 z-10 flex shrink-0 flex-wrap justify-end gap-2 border-t border-slate-200/80 bg-inherit px-5 py-3">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function ConfirmDialog({ title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', destructive, onConfirm, onCancel }: {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal title={title} onClose={onCancel} footer={
      <>
        <button type="button" onClick={onCancel} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600">{cancelLabel}</button>
        <button type="button" onClick={onConfirm} className={cn('rounded-lg px-3 py-1.5 text-xs font-semibold text-white', destructive ? 'bg-rose-600 hover:bg-rose-700' : 'bg-navy hover:bg-navy-deep')}>{confirmLabel}</button>
      </>
    }>
      <div className="text-xs leading-5 text-slate-600">{message}</div>
    </Modal>
  );
}

type ToastAction = { label: string; onClick: () => void };
type Toast = { id: number; kind: 'success' | 'error' | 'info'; text: string; action?: ToastAction };
const ToastContext = createContext<{ push: (kind: Toast['kind'], text: string, action?: ToastAction) => void }>({ push: () => {} });
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const timers = useRef<number[]>([]);
  useEffect(() => {
    const activeTimers = timers.current;
    return () => activeTimers.forEach(window.clearTimeout);
  }, []);
  const dismiss = useCallback((id: number) => setToasts(current => current.filter(toast => toast.id !== id)), []);
  const push = useCallback((kind: Toast['kind'], text: string, action?: ToastAction) => {
    const id = Date.now() + Math.random();
    setToasts(current => [...current, { id, kind, text, action }]);
    const timer = window.setTimeout(() => {
      dismiss(id);
      timers.current = timers.current.filter(activeTimer => activeTimer !== timer);
    }, 4000);
    timers.current.push(timer);
  }, [dismiss]);
  useEffect(() => {
    const onSaved = (event: Event) => {
      const filename = (event as CustomEvent<string>).detail;
      if (filename) push('success', `Saved to Download/thehub/${filename}`);
    };
    window.addEventListener(EXPORT_SAVED_EVENT, onSaved);
    return () => window.removeEventListener(EXPORT_SAVED_EVENT, onSaved);
  }, [push]);
  return (
    <ToastContext.Provider value={{ push }}>
      {children}
      {createPortal(
        <div aria-live="polite" aria-atomic="false" className="pointer-events-none fixed bottom-4 right-4 z-[80] flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2">
          {toasts.map(toast => (
            <div key={toast.id} role={toast.kind === 'error' ? 'alert' : 'status'} className={cn('pointer-events-auto flex items-start gap-2 rounded-xl border px-3 py-2 text-xs font-semibold shadow-lg',
              toast.kind === 'success' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : toast.kind === 'error' ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-blue-200 bg-blue-50 text-blue-800')}>
              <span className="min-w-0 flex-1 break-words">{toast.text}</span>
              {toast.action && <button type="button" onClick={() => { dismiss(toast.id); toast.action?.onClick(); }} className="shrink-0 rounded-lg bg-slate-100 px-2 py-1 text-[10px] font-bold underline">{toast.action.label}</button>}
              <button type="button" aria-label="Dismiss notification" onClick={() => dismiss(toast.id)} className="rounded p-0.5 opacity-70 hover:opacity-100">✕</button>
            </div>
          ))}
        </div>,
        document.body,
      )}
    </ToastContext.Provider>
  );
}

export function FormField({ label, children, error }: { label: string; children: React.ReactNode; error?: string }) {
  return (
    <label className="mb-2 block">
      <span className="mb-1 block text-[11px] font-semibold text-slate-500">{label}</span>
      {children}
      {error && <span role="alert" className="mt-1 block text-[11px] font-semibold text-rose-600">{error}</span>}
    </label>
  );
}

export { inputCls };
