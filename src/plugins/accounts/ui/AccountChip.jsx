import { accountOf, signOutOf } from './account.js'
import { isGuest } from './guestSetup.js'

/**
 * Place 'top-bar': who is signed in, and Sign out; in a public bot, Public access and End session.
 * Nothing while the bot runs without the accounts gateway.
 */
export default function AccountChip({ status }) {
  if (isGuest(status)) {
    return (
      <span className="pill" title="Paper money only. Nothing is kept on the server; your assets and strategies stay in this browser.">
        Public access, paper only
        <a href={signOutOf(status)} style={{ marginLeft: 8 }}>End session</a>
      </span>
    )
  }
  const email = accountOf(status)
  if (!email) return null
  return (
    <span className="pill" title="Signed in with Google. This account has its own strategies, settings and portfolio.">
      {email}
      <a href={signOutOf(status)} style={{ marginLeft: 8 }}>Sign out</a>
    </span>
  )
}
