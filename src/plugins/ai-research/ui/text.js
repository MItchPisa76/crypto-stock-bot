/**
 * Pure helpers and texts of the ai-research Settings dialog (tested in ../test/ui_text.test.js).
 * GPT_INSTRUCTIONS is also printed in docs/ai-research.md: a test keeps the two the same.
 */
import { localTime } from '../../../../client/src/format.js'

/** Problems of an address for a custom GPT's Actions: they need https on port 443 (the standard port). */
export function addressProblems(origin) {
  let u
  try { u = new URL(String(origin || '')) } catch { return ['This address could not be read.'] }
  const out = []
  if (u.protocol !== 'https:') out.push('ChatGPT needs an https address: open the dashboard through https first.')
  if (u.port && u.port !== '443') out.push(`ChatGPT Actions only call port 443, and this address uses port ${u.port}: forward port 443 on the router to the bot (or the accounts gateway) and open the dashboard without ":${u.port}".`)
  if (['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)) out.push('This is an address of this computer only: ChatGPT cannot reach it. Open the dashboard through its public address.')
  return out
}

/** The schema address the GPT editor can import, for the address the dashboard is open on. */
export const schemaUrl = (origin) => `${origin}/api/ai/openapi?server=${encodeURIComponent(origin)}`

/** Recap line on the Plugins tab, from the status field `aiResearch`. */
export function recap({ status }) {
  const v = status?.aiResearch
  if (!v) return null
  if (!v.hasKey) return 'No AI key yet: AI access is off'
  return `AI key made ${localTime(v.createdAt)}${v.lastUsedAt ? `, last used ${localTime(v.lastUsedAt)}` : ', not used since the start'}`
}

/** The lines for a terminal (research script, MCP server) on another computer, for this address and key. */
export function envLines(origin, key) {
  return [`BOT_URL=${origin}`, `BOT_AI_KEY=${key || '<your AI key>'}`]
}

export const GPT_INSTRUCTIONS = `You help the owner of a paper-trading bot find better strategy settings. Through the actions you can read one account of the bot, backtest values on its assets and save good values in your own test profile "AI tests". You cannot change what the bot runs, and you cannot trade.

How to work:
1. Call getAccount first: it lists the mode, each asset with its strategy, option and signal values, stops and costs. Call listStrategies to see which options exist, their limits and choices.
2. Before you propose, look at listTrades for the asset: why trades ended (stop-loss, take-profit, signal) shows what to change.
3. Test with runBacktest: one asset, one strategy, a few values changed at a time. If the answer says status running, call getBacktest with its id after about 20 seconds.
4. Judge a result by totalReturnPct, maxDrawdownPct, sharpe, profitFactor and the number of trades, always against buyAndHold, and check that the recent part (the latest third) agrees. Fewer than 30 trades proves little. Be wary of values that only win on the whole period: that is overfitting.
5. Percent values are fractions: 0.02 = 2%. Fees and slippage are already in the results.
6. When the owner agrees, save the best values with updateTestProfile (per asset: strategy and values). getTestProfile shows what is in it. Stops and targets (risk) are not part of a profile: tell the owner to set them on the Settings tab.
7. At the end give the best values found as a short list (asset, strategy, option = value) and say how sure you are. To try them, the owner switches to the "AI tests" profile in the top bar (paper trading) and can switch back at any time; say so.

Answer in the language the owner writes in. Never promise profits.`
