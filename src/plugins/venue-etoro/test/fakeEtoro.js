/**
 * A fake eToro for the tests: answers by "METHOD path" with what a test sets, records every call.
 * No network. Answers can be objects (sent as JSON with 200), { status, body, headers } or functions (call) -> one of those.
 */
export function fakeEtoro(routes = {}) {
  const calls = [];
  const fetchFn = async (url, opts = {}) => {
    const u = new URL(url);
    const call = { method: opts.method || 'GET', path: u.pathname, query: Object.fromEntries(u.searchParams), headers: opts.headers || {}, body: opts.body ? JSON.parse(opts.body) : undefined };
    calls.push(call);
    let r = routes[`${call.method} ${call.path}`];
    if (typeof r === 'function') r = r(call);
    if (r === undefined) r = { status: 404, body: { title: 'Not Found' } };
    const res = r && typeof r.status === 'number' ? r : { status: 200, body: r };
    return {
      ok: res.status >= 200 && res.status < 300,
      status: res.status,
      headers: { get: (k) => (res.headers || {})[k.toLowerCase()] ?? null },
      text: async () => (res.body === undefined ? '' : JSON.stringify(res.body)),
    };
  };
  return { fetchFn, calls, routes };
}

/** Keys in process.env for one test; returns a function that restores the previous values. */
export function withKeys(values) {
  const before = Object.fromEntries(Object.keys(values).map(k => [k, process.env[k]]));
  for (const [k, v] of Object.entries(values)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  return () => { for (const [k, v] of Object.entries(before)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } };
}

export const DEMO_KEYS = { ETORO_API_KEY: 'demo-api-key', ETORO_USER_KEY: 'demo-user-key', ETORO_LIVE_API_KEY: undefined, ETORO_LIVE_USER_KEY: undefined };

/** A wait that does not wait (rate gates in tests). */
export const noWait = async () => {};
