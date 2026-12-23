import { isAllowed, addAccount } from './accountList.js';

/**
 * The accounts while the gateway runs. Anyone signed in (Cloudflare Access, or the gateway's own Google sign-in)
 * can register an account (folder, port, bot started), unless the email is blocked or the bot already has `max`
 * accounts (each account is a bot process, so the number is capped: ACCOUNTS_MAX). The gateway asks `look` on
 * each visit and `find` only when the person presses Register a new account.
 */
export class AccountBook {
  /**
   * @param accounts  from planAccounts (each with `allowed`)
   * @param rule      { allowed, deny } email lists (settings.js)
   * @param save      (accounts) => write accounts.json
   * @param start     (account) => start its bot
   * @param end       (account) => stop its bot and set its files aside (Cancel account); may return a promise
   */
  constructor({ accounts, rule, firstPort, max, save, start, end = () => {} }) {
    Object.assign(this, { accounts, rule, firstPort, max, save, start, end });
    this.leaving = new Set(); // emails being cancelled: no new account for them until their files are set aside
  }

  /** Like find, but never makes an account: { missing: true } for an email that may register. */
  look(email) {
    if (!isAllowed(email, this.rule)) return { refused: 'blocked' };
    const known = this.accounts.find((a) => a.email === email);
    if (known) return { account: known };
    if (this.accounts.filter((a) => a.allowed).length >= this.max) return { refused: 'full' };
    return { missing: true };
  }

  /** The account with this folder name (`id`), only when it may use the bot and is not being cancelled; else null. */
  byId(id) {
    const account = this.accounts.find((a) => a.id === id);
    return account && account.allowed !== false && isAllowed(account.email, this.rule) && !this.leaving.has(account.email) ? account : null;
  }

  /** Register (or find): { account } (its bot runs), { account, created: true } (its bot just started), or { refused: 'blocked' | 'full' | 'leaving' } */
  find(email) {
    if (!isAllowed(email, this.rule)) return { refused: 'blocked' };
    if (this.leaving.has(email)) return { refused: 'leaving' };
    const known = this.accounts.find((a) => a.email === email);
    if (known) return { account: known };
    if (this.accounts.filter((a) => a.allowed).length >= this.max) return { refused: 'full' };
    const account = addAccount(this.accounts, email, this.firstPort);
    account.allowed = true;
    this.save(this.accounts);
    this.start(account);
    return { account, created: true };
  }

  /** Cancel account: taken off the list (saved), its bot stopped and its files set aside. false = no such account. */
  cancel(email) {
    const at = this.accounts.findIndex((a) => a.email === email);
    if (at < 0) return false;
    const [account] = this.accounts.splice(at, 1);
    this.save(this.accounts);
    this.leaving.add(email);
    Promise.resolve()
      .then(() => this.end(account))
      .catch((err) => console.error(`Accounts: cancelling ${email}: ${err.message}`))
      .finally(() => this.leaving.delete(email));
    return true;
  }
}
