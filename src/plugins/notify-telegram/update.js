import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import logger from '../../logger.js';
import { redact } from '../../secrets/redact.js';
import config from '../../config.js';

/**
 * Update and restart the bot from Telegram (/reset). After /confirm, a bash command starts 5 seconds later
 * (so the reply reaches Telegram first) and runs, in the bot's folder:
 *   git pull
 *   npm install
 *   cd client && npm install && cd ..
 *   npm start                      (after stopping this bot, which frees the port)
 * The bot is stopped only when the first three steps worked; if one fails, the bot keeps running and
 * sends the end of the log to Telegram. Output goes to data/reset.log. The restarted bot runs in the
 * background (not in the terminal it was started from) and says so in Telegram once it is up.
 * Fixed commands only: nothing from the message reaches the shell. Needs bash (Linux, macOS, WSL).
 *
 * Started with npm start (scripts/run.js, which sets BOT_RUN_LOOP and a message channel), the bot only asks
 * npm start for the update instead: the same steps plus the dashboard build run there, in the terminal you
 * started it from, while the bot keeps trading; npm start then restarts the bot in that terminal
 * (scripts/updateSteps.js). A failed step is sent back here and reported in Telegram; the bot keeps running.
 */

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..'); // the bot's folder
export const DELAY_S = 5;
export const LOG = (root) => path.join(root, 'data', 'reset.log');
export const MARK = (root) => path.join(root, 'data', 'reset.json');

// $BOT_PID, $BOT_PORT, $BOT_HOST, $START_ARGS and $DELAY come from the environment, never from the chat.
// Stopping the old bot: the npm start that launched it (scripts/run.js, up to 3 levels up) is stopped, which
// stops its whole tree (a --watch dev run included); then the bot itself if it is still there (forced after
// 30 s); then the script waits until the port is free. If a leftover copy of this bot (src/server.js run from
// this folder) still holds the port it is stopped too; another program is never touched. npm start runs only
// once the port is free.
export const SCRIPT = `set -u
log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*"; }
fail() { log "$1 failed: the bot keeps running the current version"; exit "$2"; }
sleep "$DELAY"
log "git pull"; git pull || fail "git pull" 11
log "npm install"; npm install || fail "npm install" 12
log "cd client && npm install"; (cd client && npm install) || fail "npm install in client" 13
cmd_of() { ps -o command= -p "$1" 2>/dev/null; }
parent_of() { ps -o ppid= -p "$1" 2>/dev/null | tr -d ' '; }
cwd_of() { readlink "/proc/$1/cwd" 2>/dev/null || lsof -a -p "$1" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p'; }
port_free() { node -e "const s=require('net').createServer();s.once('error',()=>process.exit(1));s.listen(Number(process.env.BOT_PORT),process.env.BOT_HOST,()=>s.close(()=>process.exit(0)))"; }
TOP="$BOT_PID"; P="$BOT_PID"
for i in 1 2 3; do
  P=$(parent_of "$P"); [ -n "$P" ] && [ "$P" -gt 1 ] || break
  case "$(cmd_of "$P")" in *scripts/run.js*) TOP="$P";; esac
done
if [ "$TOP" != "$BOT_PID" ]; then log "stopping the old bot: npm start (pid $TOP) and the bot (pid $BOT_PID)"; else log "stopping the old bot (pid $BOT_PID)"; fi
kill -TERM "$TOP" 2>/dev/null
for i in $(seq 1 30); do kill -0 "$BOT_PID" 2>/dev/null || break; sleep 1; done
kill -0 "$BOT_PID" 2>/dev/null && { log "still running after 30 s: forcing it"; kill -KILL "$BOT_PID"; sleep 1; }
[ "$TOP" != "$BOT_PID" ] && kill -0 "$TOP" 2>/dev/null && { sleep 2; kill -0 "$TOP" 2>/dev/null && kill -KILL "$TOP"; }
for i in $(seq 1 30); do port_free && break; sleep 1; done
if ! port_free; then
  for h in $(lsof -t -iTCP:"$BOT_PORT" -sTCP:LISTEN 2>/dev/null); do
    case "$(cmd_of "$h")" in
      *src/server.js*) if [ "$(cwd_of "$h")" = "$PWD" ]; then log "port $BOT_PORT still held by an old copy of the bot (pid $h): stopping it"; kill -TERM "$h"; else log "port $BOT_PORT is used by a program from another folder (pid $h): left alone"; fi;;
      *) log "port $BOT_PORT is used by another program (pid $h): left alone";;
    esac
  done
  for i in $(seq 1 15); do port_free && break; sleep 1; done
fi
port_free || { log "port $BOT_PORT is still in use, so npm start would fail: stop the program using it, then run npm start"; exit 21; }
log "old bot stopped, port $BOT_PORT free"
log "npm start $START_ARGS"
exec npm start $START_ARGS
`;

/** Hide tokens in remote URLs (https://user:token@host) and every known secret. */
export function clean(text) {
  return redact(String(text || '').replace(/(\w+:\/\/)[^\s/@]+@/g, '$1***@')).trim();
}

export function logTail(root = ROOT, lines = 12, chars = 1500) {
  let t = '';
  try { t = fs.readFileSync(LOG(root), 'utf8'); } catch { return ''; }
  t = clean(t).split(/\r?\n/).filter(Boolean).slice(-lines).join('\n');
  return t.length > chars ? `…${t.slice(-chars)}` : t;
}

let child = null;
let asked = false;      // an update asked from npm start, not answered yet
let reportFail = null;  // onFail of that request
let listening = false;

/** The message channel to npm start, when the bot was started by it (else null: the bash script is used). */
function launcher() {
  if (process.env.BOT_RUN_LOOP !== '1' || typeof process.send !== 'function') return null;
  return { send: (m) => process.send(m), on: (fn) => process.on('message', fn) };
}

function askLauncher(parent, root, onFail, now) {
  if (asked) return 'An update is already running. Wait for its result.';
  if (!listening) {
    listening = true;
    parent.on((m) => {
      if (m?.type !== 'update-failed') return;
      asked = false;
      try { fs.rmSync(MARK(root), { force: true }); } catch { /* gone */ }
      logger.error(`[TELEGRAM] /reset failed at ${m.step}`);
      reportFail?.(`❌ Update failed at ${m.step}. The bot keeps running the current version.\n\n${clean(m.tail) || 'The output is in the terminal where npm start runs.'}`);
    });
  }
  fs.mkdirSync(path.join(root, 'data'), { recursive: true });
  fs.writeFileSync(MARK(root), JSON.stringify({ at: now }));
  try { parent.send({ type: 'update' }); } catch (err) { return `Could not start the update: ${err.message}`; }
  asked = true;
  reportFail = onFail;
  logger.warn('[TELEGRAM] /reset: update asked from npm start');
  return 'Updating now in the terminal where npm start runs: git pull, npm install, npm install in the client folder, build the dashboard, then the bot restarts there. Trading goes on until then. I will write again when the bot is back (or if a step fails).';
}

/**
 * Start the update. `onFail(text)` is called (in this process) if a step fails before the restart.
 * Returns the Telegram reply. `spawnImpl`, `platform` and `parent` (the channel to npm start) are for the tests.
 */
export function startReset({ root = ROOT, pid = process.pid, port = config.server.port, host = config.server.host, demo = process.env.DEMO === 'true', onFail = () => {}, spawnImpl = spawn, platform = process.platform, now = Date.now(), parent = launcher() } = {}) {
  if (parent) {
    if (!fs.existsSync(path.join(root, '.git'))) return 'This folder is not a git clone, so git pull cannot update it. Nothing was done.';
    return askLauncher(parent, root, onFail, now);
  }
  if (platform === 'win32') return '/reset needs bash, so it does not run on Windows. Update by hand: git pull, npm install, cd client, npm install, cd .., npm start.';
  if (child) return 'An update is already running. Wait for its result.';
  if (!fs.existsSync(path.join(root, '.git'))) return 'This folder is not a git clone, so git pull cannot update it. Nothing was done.';
  fs.mkdirSync(path.join(root, 'data'), { recursive: true });
  const out = fs.openSync(LOG(root), 'w');
  const env = { ...process.env, BOT_PID: String(pid), BOT_PORT: String(port), BOT_HOST: String(host), START_ARGS: demo ? '-- --demo' : '', DELAY: String(DELAY_S), GIT_TERMINAL_PROMPT: '0' };
  try {
    child = spawnImpl('bash', ['-c', SCRIPT], { cwd: root, env, detached: true, stdio: ['ignore', out, out] });
  } catch (err) {
    child = null;
    return `Could not start the update: ${err.message}`;
  } finally {
    fs.closeSync(out);
  }
  fs.writeFileSync(MARK(root), JSON.stringify({ at: now }));
  logger.warn(`[TELEGRAM] /reset: update starts in ${DELAY_S} s (log: data/reset.log)`);
  child.on('error', (err) => { child = null; onFail(`The update could not run: ${err.message}`); });
  child.on('exit', (code) => {
    child = null;
    try { fs.rmSync(MARK(root), { force: true }); } catch { /* gone */ }
    if (code === 0) return; // exec npm start replaced the script: only reached if this bot was not stopped
    logger.error(`[TELEGRAM] /reset failed (exit ${code}), see data/reset.log`);
    onFail(`❌ Update failed. The bot keeps running the current version.\n\n${logTail(root) || '(no output)'}`);
  });
  child.unref();
  return `Updating in ${DELAY_S} seconds: git pull, npm install, npm install in the client folder, then the bot restarts with npm start. Trading goes on until then. I will write again when the bot is back (or if a step fails). Log: data/reset.log on the computer.`;
}

/** Called once the restarted bot runs: the message to send, or null if this start did not come from /reset. */
export function afterReset({ root = ROOT, version = '', now = Date.now() } = {}) {
  let mark;
  try { mark = JSON.parse(fs.readFileSync(MARK(root), 'utf8')); } catch { return null; }
  try { fs.rmSync(MARK(root), { force: true }); } catch { /* gone */ }
  if (!(mark?.at > now - 30 * 60_000)) return null; // stale marker
  // npm start's update wrote its steps into the marker; the bash script's are its own lines in the log,
  // plus what git pull said (the line after it)
  let steps = Array.isArray(mark.steps) ? mark.steps.map(l => `${/^\s/.test(l) ? '  ' : ''}${clean(l)}`) : [];
  if (!steps.length) try {
    const lines = clean(fs.readFileSync(LOG(root), 'utf8')).split(/\r?\n/);
    lines.forEach((l, i) => {
      if (/^\[\d{4}-\d\d-\d\d [\d:]+\] /.test(l)) steps.push(l.replace(/^\[[^\]]+\] /, '- '));
      if (/\] git pull$/.test(l) && lines[i + 1]) steps.push(`  ${lines[i + 1].slice(0, 200)}`);
    });
  } catch { /* no log */ }
  return `✅ Bot restarted after /reset${version ? `, version ${version}` : ''}.${steps.length ? `\n${steps.join('\n')}` : ''}`;
}
