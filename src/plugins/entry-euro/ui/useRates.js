/**
 * The ECB euro rates for the entry values, shared by every row: one request per currency (GET /api/entry-euro),
 * from the earliest opening day any row needs. Asked again for an earlier day, or after ASK_AGAIN_MS.
 */
import { useEffect, useState } from 'react'
import { api } from '../../../../client/src/api.js'

export const ASK_AGAIN_MS = 30 * 60_000

const tables = {} // CCY -> { from, at, table, busy }
const listeners = new Set()
const tell = () => { for (const fn of listeners) fn() }

function ask(ccy, from) {
  const have = tables[ccy]
  if (have?.busy) return
  if (have && have.from <= from && Date.now() - have.at < ASK_AGAIN_MS) return
  const start = have && have.from < from ? have.from : from
  tables[ccy] = { ...have, busy: true }
  api.get(`/api/entry-euro?ccy=${ccy}&from=${start}`)
    .then((table) => { tables[ccy] = { from: start, at: Date.now(), table } })
    .catch((err) => { tables[ccy] = { from: start, at: Date.now(), table: { rates: {}, error: err.message } } })
    .finally(tell)
}

/** The rate table of `ccy` covering `day` ('YYYY-MM-DD'): { rates } / { fixed } / null while loading. */
export function useRates(ccy, day) {
  const [, redraw] = useState(0)
  useEffect(() => {
    const fn = () => redraw((n) => n + 1)
    listeners.add(fn)
    return () => { listeners.delete(fn) }
  }, [])
  useEffect(() => { if (ccy && ccy !== 'EUR' && day) ask(ccy, day) }, [ccy, day])
  return ccy ? tables[ccy]?.table ?? null : null
}
