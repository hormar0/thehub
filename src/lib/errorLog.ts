import { APP_VERSION, BUILD_MODE } from '../version';

export type ErrorSource = 'window' | 'unhandledrejection' | 'errorboundary' | 'storage' | 'manual';

export interface ErrorLogEntry {
  id: string;
  timestamp: string;
  source: ErrorSource;
  message: string;
  stack?: string;
  componentStack?: string;
  appVersion: string;
  mode: string;
  userAgent: string;
}

const FALLBACK_KEY = 'the-hub-error-log-v1';
const MAX_ENTRIES = 100;
const ENDPOINT = '/__hub-error-log';

function uid(): string {
  return `err-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function getErrorLog(): ErrorLogEntry[] {
  try {
    const raw = localStorage.getItem(FALLBACK_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ErrorLogEntry[]) : [];
  } catch {
    return [];
  }
}

export function logError(source: ErrorSource, message: string, stack?: string, componentStack?: string): ErrorLogEntry {
  const entry: ErrorLogEntry = {
    id: uid(),
    timestamp: new Date().toISOString(),
    source,
    message,
    stack,
    componentStack,
    appVersion: APP_VERSION,
    mode: BUILD_MODE,
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown',
  };

  try {
    const entries = [entry, ...getErrorLog()].slice(0, MAX_ENTRIES);
    localStorage.setItem(FALLBACK_KEY, JSON.stringify(entries));
  } catch {
    /* storage unavailable */
  }

  try {
    void fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(entry),
      keepalive: true,
    }).catch(() => {
      /* server endpoint unavailable (e.g. static hosting) — localStorage copy retained */
    });
  } catch {
    /* fetch unavailable */
  }

  return entry;
}

export function clearErrorLog(): void {
  try {
    localStorage.removeItem(FALLBACK_KEY);
  } catch {
    /* ignore */
  }
}

export function installGlobalErrorHandlers(): void {
  window.addEventListener('error', (e) => {
    logError('window', e.message, e.error instanceof Error ? e.error.stack : undefined);
  });
  window.addEventListener('unhandledrejection', (e) => {
    const reason = e.reason;
    logError(
      'unhandledrejection',
      reason instanceof Error ? reason.message : String(reason),
      reason instanceof Error ? reason.stack : undefined,
    );
  });
}
