/** Real-money keys (every name with LIVE_), the only ones behind the master password: same rule as src/secrets/keyRing.js. */
export const isRealMoneyKey = (env) => /(^|_)LIVE_/.test(String(env))
