/** The latest euro rates of these currencies (GET /api/currency-portfolios/rates), asked again every 30 minutes. */
import { useEffect, useState } from 'react'
import { api } from '../../../../client/src/api.js'

const ASK_AGAIN_MS = 30 * 60_000

/** { rates, error } for the currencies ('USD', 'GBP', …), or null while loading. */
export function useRates(ccys) {
  const key = ccys.join(',')
  const [answer, setAnswer] = useState(null)
  useEffect(() => {
    if (!key) { setAnswer({ rates: {} }); return undefined }
    let gone = false
    const ask = () => api.get(`/api/currency-portfolios/rates?ccys=${key}`)
      .then((a) => { if (!gone) setAnswer(a) })
      .catch((err) => { if (!gone) setAnswer({ rates: {}, error: err.message }) })
    ask()
    const id = setInterval(ask, ASK_AGAIN_MS)
    return () => { gone = true; clearInterval(id) }
  }, [key])
  return answer
}
