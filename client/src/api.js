const KEY = 'bot-token'
export const getToken = () => { try { return localStorage.getItem(KEY) || '' } catch { return '' } }
export const setToken = (v) => { try { localStorage.setItem(KEY, v) } catch { /* private mode */ } }

async function request(method, path, body) {
  const token = getToken()
  const res = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { 'X-Auth-Token': token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  let data = {}
  try { data = await res.json() } catch { /* empty body */ }
  if (res.status === 401) {
    window.dispatchEvent(new Event('auth-required'))
    throw new Error('This action needs the dashboard token.')
  }
  if (!res.ok || data.success === false) throw new Error(data.message || `Request failed (${res.status})`)
  return data
}

export const api = {
  get: (p) => request('GET', p),
  post: (p, b = {}) => request('POST', p, b),
}
