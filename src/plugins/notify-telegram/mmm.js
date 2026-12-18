import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import logger from '../../logger.js';
import { ROOT, DELAY_S, LOG, MARK, logTail } from './update.js';

/**
 * /reset <target>: restart the bot with the project's MMM.sh (`MMM.sh start main` or `MMM.sh start 96` for
 * pull request 96). MMM.sh itself stops this bot (npm run stop), checks out main or the pull request and
 * runs npm start.
 *
 * Output: when this bot writes to a terminal, the restarted bot writes to the same terminal (and to
 * data/reset.log), so its output is not lost. It runs there in the background: Ctrl+C does not reach it,
 * stop it with `npm run stop`. Without a terminal the output is only in data/reset.log.
 *
 * Only `main`, `lastpr` or a pull request number get through (TARGET); it reaches the script as the variable
 * $MMM_TARGET, quoted, never as shell text. `lastpr` (/reset lastPR) = the pull request with the highest
 * number on GitHub (git ls-remote, merged or closed ones included), found by the script itself. A pull
 * request that GitHub does not have is refused before anything stops. Once MMM.sh has stopped the bot, a failing step can no longer be reported in Telegram.
 */

export const LAST = 'lastpr';
// main, lastpr (/reset lastPR, any letter case: the chat text is lowercased first) or a pull request number
export const TARGET = /^(main|lastpr|\d{1,6})$/;

// $MMM_TARGET, $MMM_LOG and $DELAY come from the environment (checked in startMmm), never from the chat.
export const MMM_SCRIPT = `set -u
exec > >(tee -a "$MMM_LOG") 2>&1
log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*"; }
sleep "$DELAY"
if [ "$MMM_TARGET" = lastpr ]; then
  MMM_TARGET=$(git ls-remote origin 'refs/pull/*/head' | grep -o 'refs/pull/[0-9]*/head$' | cut -d/ -f3 | sort -n | tail -n 1)
  case "$MMM_TARGET" in ''|*[!0-9]*) MMM_TARGET='' ;; esac # digits only, else nothing found
  [ -n "$MMM_TARGET" ] || { log "no pull request found on GitHub: the bot keeps running the current version"; exit 32; }
  log "last pull request: $MMM_TARGET"
fi
if [ "$MMM_TARGET" != main ]; then
  git ls-remote --exit-code origin "refs/pull/$MMM_TARGET/head" >/dev/null ||
    { log "pull request $MMM_TARGET not found on GitHub: the bot keeps running the current version"; exit 31; }
fi
log "MMM.sh start $MMM_TARGET"
exec sh ./MMM.sh start "$MMM_TARGET"
`;

let child = null;

/** The target in words, for the replies. */
export const whatOf = (target) => (target === 'main' ? 'main' : target === LAST ? 'the last pull request on GitHub' : `pull request ${target}`);

/**
 * Start `MMM.sh start <target>` 5 seconds from now. Returns the Telegram reply; `onFail(text)` is called
 * when the check before the restart fails (the bot keeps running). `spawnImpl`, `platform` and `tty` are for the tests.
 */
export function startMmm({ target, root = ROOT, onFail = () => {}, spawnImpl = spawn, platform = process.platform, tty = Boolean(process.stdout.isTTY), now = Date.now() } = {}) {
  if (!TARGET.test(String(target))) return `Use /reset main, /reset lastPR or /reset <pull request number>, for example /reset 96.`;
  if (platform === 'win32') return '/reset with MMM.sh needs bash, so it does not run on Windows.';
  if (child) return 'An update is already running. Wait for its result.';
  if (!fs.existsSync(path.join(root, 'MMM.sh'))) return 'MMM.sh is not in the bot folder (it comes with main: run git pull there first). Nothing was done.';
  fs.mkdirSync(path.join(root, 'data'), { recursive: true });
  fs.writeFileSync(LOG(root), '');
  const env = { ...process.env, MMM_TARGET: String(target), MMM_LOG: LOG(root), DELAY: String(DELAY_S), GIT_TERMINAL_PROMPT: '0' };
  delete env.BOT_RUN_LOOP; // npm start sets its own; the old bot's must not leak into the new one
  // a terminal: the restarted bot keeps writing to it; else everything goes to data/reset.log only
  const stdio = tty ? ['ignore', 'inherit', 'inherit'] : ['ignore', 'ignore', 'ignore'];
  try {
    child = spawnImpl('bash', ['-c', MMM_SCRIPT], { cwd: root, env, detached: true, stdio });
  } catch (err) {
    child = null;
    return `Could not start MMM.sh: ${err.message}`;
  }
  fs.writeFileSync(MARK(root), JSON.stringify({ at: now }));
  logger.warn(`[TELEGRAM] /reset ${target}: MMM.sh start ${target} in ${DELAY_S} s (log: data/reset.log)`);
  child.on('error', (err) => { child = null; onFail(`MMM.sh could not run: ${err.message}`); });
  child.on('exit', (code) => {
    child = null;
    try { fs.rmSync(MARK(root), { force: true }); } catch { /* gone */ }
    if (code === 0) return; // only reached if MMM.sh ended without stopping this bot
    logger.error(`[TELEGRAM] /reset ${target} failed (exit ${code}), see data/reset.log`);
    onFail(`❌ /reset ${target} failed. The bot keeps running the current version.\n\n${logTail(root) || '(no output)'}`);
  });
  child.unref();
  const what = whatOf(target);
  const run = target === LAST ? '<the last pull request number>' : target;
  return `Restarting in ${DELAY_S} seconds with MMM.sh start ${run}: the bot stops, switches to ${what} and starts again. ${tty ? 'Its output stays in the terminal it runs in (stop it there with npm run stop).' : 'Its output goes to data/reset.log.'} I will write again when the bot is back.`;
}
