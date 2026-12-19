import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dataDir } from './dataDir.js';

/**
 * data/bot.pid: which process runs the bot (not in demo). Lets `npm run stop` stop a bot that runs in the
 * background (for example after a Telegram /reset) and explains a busy port at start.
 */
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const pidPath = (root = ROOT) => path.resolve(root, dataDir(), 'bot.pid');

export function writePid({ root = ROOT, pid = process.pid, port, now = Date.now() } = {}) {
  fs.mkdirSync(path.dirname(pidPath(root)), { recursive: true });
  fs.writeFileSync(pidPath(root), JSON.stringify({ pid, port: Number(port), startedAt: now }));
}

/** Remove the file only if it is ours (a newer bot may have replaced it). */
export function removePid({ root = ROOT, pid = process.pid } = {}) {
  const info = readPid({ root });
  if (info && info.pid === pid) try { fs.rmSync(pidPath(root), { force: true }); } catch { /* gone */ }
}

export function readPid({ root = ROOT } = {}) {
  try {
    const o = JSON.parse(fs.readFileSync(pidPath(root), 'utf8'));
    return Number.isInteger(o?.pid) && o.pid > 0 ? o : null;
  } catch { return null; }
}

export function isAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (err) { return err.code === 'EPERM'; }
}

/** Plain words for a port that is already taken. */
export function portBusyText({ port, host, info, alive }) {
  const url = `http://${host === '127.0.0.1' ? 'localhost' : host}:${port}`;
  const lines = [`Port ${port} is already in use, so this copy of the bot did not start (nothing was traded or changed).`];
  if (info && alive && Number(info.port) === Number(port)) {
    lines.push(`Another copy of the bot is already running (process ${info.pid}, started ${new Date(info.startedAt).toLocaleString()}). It may run in the background, for example after a Telegram /reset.`);
    lines.push(`- To use it, open ${url}`);
    lines.push('- To restart it here instead: npm run stop, then npm start');
  } else {
    lines.push(`Another program (maybe another copy of the bot started by hand) uses port ${port}.`);
    lines.push(`- Open ${url} to see whether it is the bot, or stop that program`);
    lines.push('- Or start this one on another port: PORT=3001 npm start');
  }
  return lines.join('\n');
}
