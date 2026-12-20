// Pure helpers for the signed-in account in the top bar (AccountChip.jsx).

/** Cloudflare Access signs out at this address on the bot's own domain (it ends the Access session). */
export const SIGN_OUT_URL = '/cdn-cgi/access/logout'

/** Where Sign out goes: the gateway's own address when it signed the person in (Google without Cloudflare). */
export function signOutOf(status) {
  const to = status?.account?.signOut
  return typeof to === 'string' && to.startsWith('/') && !to.startsWith('//') ? to : SIGN_OUT_URL
}

/** The signed-in email from the status, or null (a bot started without the gateway has none). */
export function accountOf(status) {
  const email = status?.account?.email
  return typeof email === 'string' && email ? email : null
}

/** The gateway's cookie policy page (pages.js COOKIES_PATH). */
export const COOKIES_URL = '/auth/cookies'
