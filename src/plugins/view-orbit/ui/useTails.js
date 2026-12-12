// The past prices behind the Orbit tails: the candle closes from the server (GET /api/orbit/tails, asked again
// every minute) plus every live price the dashboard gets, merged by time (orbit.js mergeSeries).
import { useEffect, useRef, useState } from 'react'
import { api } from '../../../../client/src/api.js'
import { mergeSeries } from './orbit.js'

const MINUTE = 60_000

/** want = { assetId: sinceMs }. Returns series(id) -> [{ t, price }] oldest first, from its `since` on. */
export function useTails(want, symbols) {
  const live = useRef({}) // id -> live prices seen since the view opened
  const [server, setServer] = useState({})

  // every status update: remember the new prices of the assets that have a tail
  useEffect(() => {
    const t = Date.now()
    for (const s of symbols) {
      const since = want[s.symbol]
      if (since === undefined || !(s.lastPrice > 0)) continue
      const list = (live.current[s.symbol] ||= [])
      const prev = list[list.length - 1]
      if (!prev || prev.price !== s.lastPrice || t - prev.t > 5000) list.push({ t, price: s.lastPrice })
      while (list.length && list[0].t < since) list.shift()
    }
  }, [symbols]) // eslint-disable-line react-hooks/exhaustive-deps

  // the candle closes: asked when the assets or their start (to the minute) change, and every minute
  const key = JSON.stringify(Object.fromEntries(Object.entries(want).map(([id, since]) => [id, Math.floor(since / MINUTE) * MINUTE])))
  useEffect(() => {
    let alive = true
    const load = () => api.get(`/api/orbit/tails?q=${encodeURIComponent(key)}`).then((r) => { if (alive) setServer(r || {}) }).catch(() => {})
    load()
    const id = setInterval(load, MINUTE)
    return () => { alive = false; clearInterval(id) }
  }, [key])

  return (id) => mergeSeries(server[id], live.current[id], want[id] ?? 0)
}
