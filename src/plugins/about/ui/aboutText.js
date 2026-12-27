/** The words of the About panel, without React so they can be tested. */
import { dateTime, sinceText } from '../../../../client/src/format.js'

export const PROJECT_URL = 'https://github.com/MItchPisa76/crypto-stock-bot'

/** What the bot trades with now, as the top bar says it. */
export function moneyText(status) {
  if (status?.demo) return 'Demo data, paper money'
  const real = status?.live?.assets?.length || 0
  if (!real) return 'Paper money'
  const where = status.live.sandbox ? 'on the exchange test account' : 'with real money'
  return `${real} ${real === 1 ? 'asset' : 'assets'} ${where}, the others on paper`
}

/** The panel's rows, [name, value]. */
export function aboutRows({ version, status, now = Date.now() }) {
  const rows = [['Version', version], ['Trading', moneyText(status)]]
  if (status?.startedAt) rows.push(['Running since', `${dateTime(status.startedAt)} (${sinceText(now - status.startedAt)})`])
  rows.push(['Made by', 'MItch'], ['License', 'MIT'])
  return rows
}
