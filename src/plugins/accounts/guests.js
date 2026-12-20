import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn as nodeSpawn } from 'node:child_process';
import { PASS_THROUGH } from './accountList.js';

/**
 * Public access (paper only): each visit that presses Public access gets a new bot of its own, with a fresh
 * paper account, real money off and no alerts. Nothing of it is kept on the server: its data folder sits in
 * memory (/dev/shm on Linux, else the system's temporary folder) and is deleted when the bot stops, which
 * happens when the visitor ends the session, when it has had no open request for `idleMs`, or when the
 * gateway stops. A public bot that stops is not started again. What the visitor sets up (assets, strategies,
 * signal values) is kept by their own browser (ui/guestSetup.js) and loaded into the next public bot.
 */

/** Where public bots keep their files while they run: in memory when the system has it. */
export function guestRoot() {
  const shm = '/dev/shm';
  return path.join(fs.existsSync(shm) ? shm : os.tmpdir(), 'crypto-stock-bot-public');
}

// Alerts would go out from the server's own accounts; paper-reset gives the welcome dialog its form.
const GUEST_OFF = ['notify-telegram', 'notify-email'];
const GUEST_ON = ['paper-reset', 'accounts'];

/** The environment of a public bot: its own memory folder, no .env, this computer only, never real money. */
export function guestEnv(guest, { home, endPath, demo = false, env = process.env }) {
  const out = {};
  for (const name of PASS_THROUGH) if (env[name] !== undefined) out[name] = env[name];
  Object.assign(out, {
    DATA_DIR: path.join(home, 'data'),
    ENV_FILE: path.join(home, '.env'), // never written: a public bot has no settings file
    HOST: '127.0.0.1',
    PORT: String(guest.port),
    LIVE_TRADING: 'false',
    ACCOUNT_GUEST: 'true',
    ACCOUNT_SIGN_OUT: endPath, // the top bar's End session
    PLUGINS_DISABLED: GUEST_OFF.join(','),
    PLUGINS_ENABLED: GUEST_ON.join(','),
    PLUGINS_LOCKED: 'true', // plugins.json is shared with the owner's bots
    LOG_FILES: 'off', // nothing in logs/
  });
  if (demo) out.DEMO = 'true';
  return out;
}

export class GuestBook {
  /**
   * @param code       the bot's code folder (each public bot runs src/server.js there)
   * @param dir        the memory folder for their files (guestRoot)
   * @param max        public bots at the same time (ACCOUNTS_PUBLIC_MAX)
   * @param firstPort  their ports: firstPort .. firstPort + max - 1
   * @param idleMs     a public bot with no open request for this long is stopped
   * @param endPath    the gateway address that ends a public session (top bar)
   */
  constructor({ code, dir = guestRoot(), max, firstPort, idleMs, endPath, demo = false, spawn = nodeSpawn, now = () => Date.now(), log = console.log }) {
    Object.assign(this, { code, dir, max, firstPort, idleMs, endPath, demo, spawn, now, log });
    this.guests = new Map(); // id -> { id, port, child, home, open, lastSeen }
  }

  /** Deletes what public bots of an earlier gateway left behind (it stopped without cleaning up). */
  clearLeftovers() {
    fs.rmSync(this.dir, { recursive: true, force: true });
  }

  /** A new public bot: { guest } (it is starting), or { refused: 'full' }. */
  start() {
    if (this.guests.size >= this.max) return { refused: 'full' };
    const used = new Set([...this.guests.values()].map((g) => g.port));
    let port = this.firstPort;
    while (used.has(port)) port++;
    const id = crypto.randomBytes(12).toString('base64url');
    const home = path.join(this.dir, id);
    fs.mkdirSync(path.join(home, 'data'), { recursive: true, mode: 0o700 });
    const guest = { id, port, home, open: 0, lastSeen: this.now() };
    guest.child = this.spawn(process.execPath, ['src/server.js'], {
      cwd: this.code, env: guestEnv(guest, { home, endPath: this.endPath, demo: this.demo }), stdio: 'ignore',
    });
    guest.child.on('exit', () => this.#gone(guest));
    this.guests.set(id, guest);
    this.log(`Accounts: public session started on port ${port} (${this.guests.size} of ${this.max})`);
    return { guest };
  }

  /** The running public bot with this id, or null. */
  find(id) {
    return (id && this.guests.get(id)) || null;
  }

  /** A request to this public bot started; the returned function says it ended (the bot is idle at 0 open). */
  visit(guest) {
    guest.open++;
    guest.lastSeen = this.now();
    let done = false;
    return () => {
      if (done) return;
      done = true;
      guest.open--;
      guest.lastSeen = this.now();
    };
  }

  /** Stops one public bot (End session); its folder goes when it has exited. */
  end(id) {
    const guest = this.guests.get(id);
    if (!guest) return false;
    this.guests.delete(id);
    guest.ended = true;
    guest.child.kill('SIGTERM');
    return true;
  }

  /** Stops the public bots nobody has used for `idleMs` (no open request, the dashboard's tab is closed). */
  sweep() {
    for (const guest of [...this.guests.values()]) {
      if (guest.open === 0 && this.now() - guest.lastSeen > this.idleMs) {
        this.log(`Accounts: public session on port ${guest.port} ended (not used for ${Math.round(this.idleMs / 60_000)} min)`);
        this.end(guest.id);
      }
    }
  }

  /** Stops every public bot (the gateway stops). */
  stopAll() {
    for (const id of [...this.guests.keys()]) this.end(id);
  }

  // its process ended (session ended, or it stopped by itself): off the list, its files deleted
  #gone(guest) {
    if (this.guests.get(guest.id) === guest) this.guests.delete(guest.id);
    fs.rmSync(guest.home, { recursive: true, force: true });
  }
}
