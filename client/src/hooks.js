import { useEffect, useRef, useState } from 'react'
import { api } from './api.js'

export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(id)
  }, [intervalMs])
  return now
}

export function useConfig(assetKey = '') {
  const [config, setConfig] = useState(null)
  useEffect(() => { api.get('/api/config').then(setConfig).catch(() => {}) }, [assetKey])
  return config
}

/** Live status over server-sent events, following one symbol. */
export function useLiveStatus(symbol) {
  const [status, setStatus] = useState(null)
  const [online, setOnline] = useState(false)
  useEffect(() => {
    const url = '/api/events' + (symbol ? `?symbol=${encodeURIComponent(symbol)}` : '')
    const es = new EventSource(url)
    es.onopen = () => setOnline(true)
    es.onerror = () => setOnline(false)
    es.onmessage = (e) => {
      try {
        const m = JSON.parse(e.data)
        if (m.type === 'status') { setStatus(m.data); setOnline(true) }
      } catch { /* ignore malformed frame */ }
    }
    return () => es.close()
  }, [symbol])
  return { status, online }
}

/** Raw trade records; refetched whenever the trade count changes. */
export function useTrades(totalTrades) {
  const [trades, setTrades] = useState([])
  const last = useRef(-1)
  useEffect(() => {
    if (last.current === totalTrades) return
    last.current = totalTrades
    api.get('/api/trades').then(setTrades).catch(() => {})
  }, [totalTrades])
  return trades
}

export function useLocalState(key, initial) {
  const [value, setValue] = useState(() => {
    try { return localStorage.getItem(key) ?? initial } catch { return initial }
  })
  const set = (v) => {
    setValue(v)
    try { localStorage.setItem(key, v) } catch { /* ignore */ }
  }
  return [value, set]
}
