const TOKEN_KEY = 'hub_token';
export const getToken = () => localStorage.getItem(TOKEN_KEY) || '';
export const setToken = (t: string) => { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); };

export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch('/api' + path, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Auth-Token': getToken() },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401) { setToken(''); location.reload(); }
  const ct = res.headers.get('Content-Type') || '';
  if (!res.ok || !ct.includes('application/json')) {
    const txt = await res.text().catch(() => '');
    throw new Error(`API ${method} ${path} -> HTTP ${res.status} (${ct || 'no content-type'}): ${txt.slice(0, 120)}`);
  }
  return res.json();
}
