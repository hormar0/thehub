// API client for the Python backend (PR #1). Same-origin in production (server.py serves ui/dist),
// proxied to http://127.0.0.1:8080 in vite dev.
export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch('/api' + path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}
