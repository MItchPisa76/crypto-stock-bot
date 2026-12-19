/** Recap line of the paper-reset plugin on the Plugins tab, from the status (`paperReset`). Null while the plugin is off. */
import { localTime } from '../../../../client/src/format.js'

export function recap({ status }) {
  const r = status?.paperReset
  if (!r) return null
  return r.statsSince ? `Statistics counted since ${localTime(r.statsSince)}` : 'Statistics counted from the start'
}
