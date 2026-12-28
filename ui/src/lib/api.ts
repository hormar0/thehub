const TOKEN_KEY = 'hub_token';
export const getToken = () => localStorage.getItem(TOKEN_KEY) || '';
export const setToken = (t: string) => { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); };

export class ApiError extends Error {
  status: number; data: any;
  constructor(status: number, data: any, path: string, method: string) {
    super(`API ${method} ${path} -> HTTP ${status}`);
    this.status = status; this.data = data;
  }
}

export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch('/api' + path, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Auth-Token': getToken() },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && getToken() && !path.startsWith('/login')) { setToken(''); location.reload(); }
  const ct = res.headers.get('Content-Type') || '';
  if (!res.ok) {
    if (ct.includes('application/json')) {
      const data = await res.json().catch(() => null);
      throw new ApiError(res.status, data, path, method);
    }
    const txt = await res.text().catch(() => '');
    throw new ApiError(res.status, txt.slice(0, 200), path, method);
  }
  if (!ct.includes('application/json')) throw new ApiError(res.status, null, path, method);
  return res.json();
}
