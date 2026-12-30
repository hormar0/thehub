import { APP_VERSION, BUILD_MODE } from '../version';
import { getToken } from './api';

type ErrorSource = 'window' | 'unhandledrejection' | 'errorboundary' | 'storage' | 'manual';

interface ErrorLogEntry {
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
const ENDPOINT = '/api/errors/log';

function uid() {
  return `err-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function getErrorLog(): ErrorLogEntry[] {
  try {
    const raw = localStorage.getItem(FALLBACK_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(entry => entry && typeof entry.id === 'string' && typeof entry.message === 'string') : [];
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
  } catch {}
  try {
    void fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Auth-Token': getToken() },
      body: JSON.stringify(entry),
      keepalive: true,
    }).catch(() => {});
  } catch {}
  return entry;
}

export function installGlobalErrorHandlers(): void {
  window.addEventListener('error', event => {
    logError('window', event.message, event.error instanceof Error ? event.error.stack : undefined);
  });
  window.addEventListener('unhandledrejection', event => {
    const reason = event.reason;
    logError('unhandledrejection', reason instanceof Error ? reason.message : String(reason), reason instanceof Error ? reason.stack : undefined);
  });
}
