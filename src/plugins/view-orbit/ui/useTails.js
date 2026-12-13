// The past prices behind the Orbit tails: the candle closes from the server (GET /api/orbit/tails, asked again
// every minute) plus every live price the dashboard gets, merged by time (orbit.js mergeSeries). The server's points
// also carry the strategy's fast and slow lines, for the average orbits (lines).
import { useEffect, useRef, useState } from 'react'
import { api } from '../../../../client/src/api.js'
import { lineSeries, mergeSeries } from './orbit.js'

const MINUTE = 60_000

/** '5m' | '1h' | '1d' -> milliseconds (0 when unknown). */
const candleMs = (tf) => { const m = /^(\d+)([mhd])$/.exec(String(tf || '')); return m ? Number(m[1]) * { m: MINUTE, h: 60 * MINUTE, d: 1440 * MINUTE }[m[2]] : 0 }

/**
 * want = { assetId: sinceMs }. Returns { series(id) -> [{ t, price }] oldest first, from its `since` on,
 * lines(id, 'fast' | 'slow') -> the same for that line of the strategy (candle values only) }.
 */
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

  // the candle closes: asked when the assets or their start (to the minute) change, and every minute; one candle
  // earlier than the start, so the average lines have their value at the start (the price tails start at `since`)
  const candleOf = Object.fromEntries(symbols.map((s) => [s.symbol, candleMs(s.timeframe)]))
  const key = JSON.stringify(Object.fromEntries(Object.entries(want).map(([id, since]) => [id, Math.floor((since - (candleOf[id] || 0)) / MINUTE) * MINUTE])))
  useEffect(() => {
    let alive = true
    const load = () => api.get(`/api/orbit/tails?q=${encodeURIComponent(key)}`).then((r) => { if (alive) setServer(r || {}) }).catch(() => {})
    load()
    const id = setInterval(load, MINUTE)
    return () => { alive = false; clearInterval(id) }
  }, [key])

  return {
    series: (id) => mergeSeries(server[id], live.current[id], want[id] ?? 0),
    lines: (id, key) => lineSeries(server[id], key, want[id] ?? 0),
  }
}
