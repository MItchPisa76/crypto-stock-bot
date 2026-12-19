// Pure helpers for the Settings tab's Account panel (AccountSettings.jsx).

/** The gateway's address that cancels the signed-in account (gateway.js). */
export const CANCEL_PATH = '/auth/cancel'

/** The rows of the panel from GET /api/account, or [] outside an account bot. */
export function infoRows(info) {
  if (!info?.email) return []
  return [
    ['Email', info.email],
    ['Sign-in', info.signIn === 'google' ? 'Google, through this server' : 'Google, through Cloudflare Access'],
    ['Real money', info.realMoney ? 'Allowed for this account (each platform and asset still has its own switch)' : 'Off: this account trades paper money only (the server owner decides)'],
    ['Files on the server', info.folder || 'Unknown'],
  ]
}

/** The confirmation matches the account's email, whatever the letter case and spaces around it. */
export function confirmed(typed, email) {
  return !!email && String(typed || '').trim().toLowerCase() === String(email).toLowerCase()
}
