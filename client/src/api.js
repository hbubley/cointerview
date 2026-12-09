/** Fired when the server says we're not signed in (e.g. the session expired); AuthGate shows the sign-in screen. */
export const SIGNED_OUT_EVENT = 'cointerview:signed-out';
const signedOut = (res) => {
  if (res.status === 401) window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
};

export async function api(path, { method = 'GET', body } = {}) {
  // The server only accepts JSON writes (see server/src/app.ts), so always send a JSON body.
  const send = method !== 'GET';
  const res = await fetch(path, {
    method,
    headers: send ? { 'content-type': 'application/json' } : undefined,
    body: send ? JSON.stringify(body ?? {}) : undefined,
  });
  signedOut(res);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}
