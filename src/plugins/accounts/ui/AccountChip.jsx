import { SIGN_OUT_URL, accountOf } from './account.js'

/** Place 'top-bar': who is signed in, and Sign out. Nothing while the bot runs without the accounts gateway. */
export default function AccountChip({ status }) {
  const email = accountOf(status)
  if (!email) return null
  return (
    <span className="pill" title="Signed in with Google through Cloudflare Access. This account has its own strategies, settings and portfolio.">
      {email}
      <a href={SIGN_OUT_URL} style={{ marginLeft: 8 }}>Sign out</a>
    </span>
  )
}
