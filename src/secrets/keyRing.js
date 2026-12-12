/**
 * The saved keys as one store, kept in two files:
 *   - real-money keys (every name with LIVE_: LIVE_BINANCE_API_KEY, ALPACA_LIVE_…, ETORO_LIVE_…, SAXO_LIVE_TOKENS…)
 *     in the master-password file (store.js): locked after each start until the password is typed;
 *   - every other key (demo and paper accounts, market data, alerts, Claude, the dashboard token) in the local
 *     file (localStore.js): in use from the start, no password.
 * The rest of the bot sees the same methods as before (has/get/set/delete/names/entries, state, unlock...).
 * `state` is the master file's: 'none' (no password chosen yet), 'locked' or 'unlocked'.
 */
export const isRealMoney = (name) => /(^|_)LIVE_/.test(String(name));

export class KeyRing {
  /** @param master SecretStore (password)  @param local LocalStore (no password) */
  constructor({ master, local }) {
    this.master = master;
    this.local = local;
  }

  get memoryOnly() { return this.master.memoryOnly; }
  get state() { return this.master.state; }
  get unlocked() { return this.master.unlocked; }
  exists() { return this.master.exists(); }
  create(password) { this.master.create(password); }
  lock() { this.master.lock(); }

  /**
   * Unlock the real-money keys. Keys of other kinds saved there by an earlier version move to the local file
   * (once), so they no longer wait for the password. Returns the names that moved.
   */
  unlock(password) {
    this.master.unlock(password);
    const moved = [];
    for (const [name, value] of this.master.entries()) {
      if (isRealMoney(name)) continue;
      if (!this.local.has(name)) this.local.set(name, value); // a value saved here since then wins
      this.master.delete(name);
      moved.push(name);
    }
    return moved;
  }

  #storeFor(name) { return isRealMoney(name) ? this.master : this.local; }

  has(name) { return this.#storeFor(name).has(name); }
  get(name) { return this.#storeFor(name).get(name); }
  set(name, value) {
    if (isRealMoney(name) && !this.master.unlocked) {
      throw new Error(this.master.exists() ? 'Real-money keys are locked: enter the master password first' : 'Real-money keys need a master password: choose one first');
    }
    this.#storeFor(name).set(name, value);
  }

  delete(name) {
    if (isRealMoney(name) && !this.master.unlocked) throw new Error('Real-money keys are locked: enter the master password first');
    return this.#storeFor(name).delete(name);
  }

  /** Everything readable now: the local keys, and the real-money ones while unlocked. */
  entries() { return [...this.local.entries(), ...this.master.entries().filter(([n]) => isRealMoney(n))]; }
  names() { return this.entries().map(([n]) => n); }
}
