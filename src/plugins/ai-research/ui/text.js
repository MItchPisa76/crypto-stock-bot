/**
 * Pure helpers and texts of the ai-research Settings dialog (tested in ../test/ui_text.test.js).
 */
import { localTime } from '../../../../client/src/format.js'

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
