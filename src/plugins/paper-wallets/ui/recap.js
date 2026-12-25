/** Recap line of the paper-wallets plugin on the Plugins tab, from the status (`wallets`, there only with two cashes). */
import { currencySign, money } from '../../../../client/src/format.js'

// with one of the two currencies switched off there is nothing to split, and it is not named
export const recap = ({ status }) => (status?.currencyOff ? 'Not in use: one of the two currencies is switched off' : status?.wallets
  ? `Paper cash: ${status.wallets.map((w) => `${money(w.cash)} ${currencySign(w.ccy)}`).join(' and ')}`
  : 'One paper cash')
