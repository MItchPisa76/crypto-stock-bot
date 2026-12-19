import fs from 'node:fs';
import path from 'node:path';
import { spawn as nodeSpawn } from 'node:child_process';
import { writeStarterEnv } from './starterEnv.js';

const FIRST_WAIT_MS = 5000; // a bot that stopped is started again after 5 s,
const LONGEST_WAIT_MS = 5 * 60 * 1000; // then twice as long each time it stops again, up to 5 min
const STEADY_MS = 10 * 60 * 1000; // after 10 min of running, the wait starts again from 5 s

/**
 * Runs one bot (`node src/server.js`) per account and starts it again when it stops, so accounts keep
 * trading while their owners are signed out. Each bot writes its output to <dir>/<id>/bot.log; an account with
 * no <dir>/<id>/.env gets a starter one (starterEnv.js).
 */
export class BotRunner {
  constructor({ root, dir, envFor, spawn = nodeSpawn, setTimer = setTimeout, now = () => Date.now(), log = console.log }) {
    Object.assign(this, { root, dir, envFor, spawn, setTimer, now, log });
    this.bots = new Map(); // id -> { child, startedAt, wait }
    this.stopping = false;
  }

  start(account) {
    const home = path.resolve(this.dir, account.id);
    fs.mkdirSync(path.join(home, 'data'), { recursive: true });
    if (writeStarterEnv(path.join(home, '.env'), path.join(this.root, '.env.example'), account.email)) this.log(`${account.email}: starter settings file ${path.join(home, '.env')}`);
    const out = fs.openSync(path.join(home, 'bot.log'), 'a');
    const child = this.spawn(process.execPath, ['src/server.js'], { cwd: this.root, env: this.envFor(account), stdio: ['ignore', out, out] });
    fs.closeSync(out); // the child keeps its own copy
    const bot = this.bots.get(account.id) || { wait: FIRST_WAIT_MS };
    Object.assign(bot, { child, startedAt: this.now() });
    this.bots.set(account.id, bot);
    this.log(`${account.email}: bot started on port ${account.port}`);
    child.on('exit', (code) => this.#stopped(account, bot, code));
  }

  /**
   * Stops one account's bot for good (Cancel account): not started again. Resolves once it has exited
   * (it saves its state on SIGTERM), or after `forceMs` when it is killed.
   */
  stop(account, forceMs = 15_000) {
    const bot = this.bots.get(account.id);
    if (!bot) return Promise.resolve();
    bot.ended = true;
    this.bots.delete(account.id);
    if (bot.child.exitCode != null) return Promise.resolve();
    return new Promise((resolve) => {
      bot.child.once('exit', () => resolve());
      bot.child.kill('SIGTERM');
      this.setTimer(() => { bot.child.kill('SIGKILL'); resolve(); }, forceMs);
    });
  }

  #stopped(account, bot, code) {
    if (this.stopping || bot.ended) return;
    if (this.now() - bot.startedAt > STEADY_MS) bot.wait = FIRST_WAIT_MS;
    this.log(`${account.email}: bot stopped (code ${code}), starting it again in ${Math.round(bot.wait / 1000)} s (see ${path.join(this.dir, account.id, 'bot.log')})`);
    const wait = bot.wait;
    bot.wait = Math.min(bot.wait * 2, LONGEST_WAIT_MS);
    this.setTimer(() => { if (!this.stopping) this.start(account); }, wait);
  }

  /** Stops every bot (each saves its state on SIGTERM, as with npm run stop). */
  stopAll() {
    this.stopping = true;
    for (const { child } of this.bots.values()) child.kill('SIGTERM');
  }
}
