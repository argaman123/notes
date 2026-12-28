/** The server's API (same origin, under /api). Errors carry the HTTP status; a failed fetch is offline. */
export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

export async function api<T>(path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST'): Promise<T> {
  const json = body === undefined ? undefined : JSON.stringify(body)
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: json,
    // Finishes even if the app is left meanwhile (browsers allow that for up to 64 KB)
    keepalive: !!json && json.length < 20_000,
  })
  if (!res.ok) {
    let msg = res.statusText
    try { msg = (await res.json()).detail ?? msg } catch { /* not JSON */ }
    throw new ApiError(res.status, msg)
  }
  return res.json() as Promise<T>
}

export interface AuthState { authed: boolean; hasPassword: boolean; canSetup: boolean; passkeys: number }
