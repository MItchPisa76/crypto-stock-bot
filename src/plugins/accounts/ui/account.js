// Pure helpers for the signed-in account in the top bar (AccountChip.jsx).

/** Cloudflare Access signs out at this address on the bot's own domain (it ends the Access session). */
export const SIGN_OUT_URL = '/cdn-cgi/access/logout'

/** The signed-in email from the status, or null (a bot started without the gateway has none). */
export function accountOf(status) {
  const email = status?.account?.email
  return typeof email === 'string' && email ? email : null
}
