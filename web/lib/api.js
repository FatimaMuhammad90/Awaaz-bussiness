import { io } from 'socket.io-client';

let session = null;
try { session = JSON.parse(sessionStorage.getItem('awaaz') || 'null'); } catch { /* ignore */ }
const listeners = new Set();

export const getSession = () => session;
export const onSession = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export function setSession(s) {
  session = s;
  try { s ? sessionStorage.setItem('awaaz', JSON.stringify(s)) : sessionStorage.removeItem('awaaz'); } catch { /* ignore */ }
  listeners.forEach((fn) => fn(s));
}

let refreshing = null;
function refresh() {
  refreshing ||= fetch('/api/auth/refresh', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ refreshToken: session.refreshToken }),
  }).then(async (r) => { setSession(r.ok ? await r.json() : null); })
    .finally(() => { refreshing = null; });
  return refreshing;
}

export async function api(path, { method = 'GET', body, form } = {}, retried = false) {
  const headers = {};
  if (session) headers.authorization = `Bearer ${session.accessToken}`;
  if (body) headers['content-type'] = 'application/json';
  const res = await fetch(`/api${path}`, { method, headers, body: form || (body && JSON.stringify(body)) });
  if (res.status === 401 && session && !retried) {
    await refresh();
    if (session) return api(path, { method, body, form }, true);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `HTTP ${res.status}`), { status: res.status });
  return data;
}

export async function logout() {
  if (session) await api('/auth/logout', { method: 'POST', body: { refreshToken: session.refreshToken } }).catch(() => {});
  setSession(null);
}

export const connectSocket = () => io({ auth: (cb) => cb({ token: session?.accessToken }) });
