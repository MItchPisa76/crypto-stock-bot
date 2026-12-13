// Zoom and pause of the Orbit under the asset (the chart switch), shared by the chart and its tools, which the
// dashboard draws apart: the tools sit in the chart switch row (OrbitTools as the chart's Legend), like the line
// and candle charts' tools. Memory only, as before: a reload shows the whole orbit, turning.
import { useSyncExternalStore } from 'react'
import { FULL } from './zoom.js'

const reducedMotion = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)

let state = { view: FULL, paused: reducedMotion() }
const listeners = new Set()

/** Change the shared state: `change` is an object or a function of the current state. */
export function setToolState(change) {
  state = { ...state, ...(typeof change === 'function' ? change(state) : change) }
  for (const fn of listeners) fn()
}

const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn) }

/** The shared zoom view and pause, with setters shaped like useState's. */
export function useToolState() {
  const s = useSyncExternalStore(subscribe, () => state, () => state)
  return {
    view: s.view,
    setView: (v) => setToolState((cur) => ({ view: typeof v === 'function' ? v(cur.view) : v })),
    paused: s.paused,
    setPaused: (p) => setToolState({ paused: Boolean(p) }),
  }
}
