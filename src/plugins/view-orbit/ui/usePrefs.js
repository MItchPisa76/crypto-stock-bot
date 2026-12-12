// The Orbit view's choices (lightning, trail, speed, short / long period), kept in this browser. Shared by the view and the plugin's
// Settings dialog (OrbitSettings.jsx) with useSharedLocal, so a change in the dialog shows in the view at once.
import { useSharedLocal } from '../../../../client/src/hooks.js'
import { longHoursOf, normalizeLightning, normalizeSpeed, normalizeTrail, periodOf, speedMode } from './orbit.js'

export const KEYS = { lightning: 'bot-orbit-lightning', speed: 'bot-orbit-speed', mode: 'bot-orbit-speed-mode', trail: 'bot-orbit-trail', period: 'bot-orbit-period', longHours: 'bot-orbit-long-hours' }

export function useOrbitPrefs() {
  const [l, setL] = useSharedLocal(KEYS.lightning, '')
  const [s, setS] = useSharedLocal(KEYS.speed, '')
  const [m, setM] = useSharedLocal(KEYS.mode, 'candles')
  const [t, setT] = useSharedLocal(KEYS.trail, '')
  const [pd, setPd] = useSharedLocal(KEYS.period, 'short')
  const [lh, setLh] = useSharedLocal(KEYS.longHours, '24')
  return {
    lightning: normalizeLightning(l), setLightning: (v) => setL(JSON.stringify(normalizeLightning(v))),
    speed: normalizeSpeed(s), setSpeed: (v) => setS(JSON.stringify(normalizeSpeed(v))),
    mode: speedMode(m), setMode: setM,
    trail: normalizeTrail(t), setTrail: (v) => setT(JSON.stringify(normalizeTrail(v))),
    period: periodOf(pd), setPeriod: (v) => setPd(periodOf(v)),
    longHours: longHoursOf(lh), setLongHours: (v) => setLh(String(longHoursOf(v))),
  }
}

/** Read the saved choices without React, for the recap line on the Plugins tab. */
export function savedPrefs() {
  const get = (k, d) => { try { return localStorage.getItem(k) ?? d } catch { return d } }
  return {
    lightning: normalizeLightning(get(KEYS.lightning, '')), speed: normalizeSpeed(get(KEYS.speed, '')),
    mode: speedMode(get(KEYS.mode, 'candles')), trail: normalizeTrail(get(KEYS.trail, '')),
    period: periodOf(get(KEYS.period, 'short')), longHours: longHoursOf(get(KEYS.longHours, '24')),
  }
}
