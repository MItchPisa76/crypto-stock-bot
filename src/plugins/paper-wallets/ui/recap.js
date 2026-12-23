/** Recap line of the paper-wallets plugin on the Plugins tab, from the status (`wallets`, there only with two cashes). */
import { currencySign, money } from '../../../../client/src/format.js'

export const recap = ({ status }) => (status?.wallets
  ? `Paper cash: ${status.wallets.map((w) => `${money(w.cash)} ${currencySign(w.ccy)}`).join(' and ')}`
  : 'One paper cash')
