// The update that npm start runs when Telegram asks for one (/reset + /confirm), in the same terminal.
// The bot keeps running while these steps run; it is restarted only when all of them worked.
// `run(cmd, args, cwd, { capture })` runs one command and returns { status, output } (output only with capture).
import fs from 'node:fs';
import path from 'node:path';

/** The fixed steps, in order. Nothing from the chat reaches them. */
export function updateSteps({ root, npm }) {
  const client = path.join(root, 'client');
  return [
    { name: 'git pull', cmd: 'git', args: ['pull'], cwd: root, capture: true }, // its answer goes into the Telegram message
    { name: 'npm install', cmd: npm, args: ['install'], cwd: root },
    { name: 'npm install in client', cmd: npm, args: ['install'], cwd: client },
    { name: 'build the dashboard', cmd: npm, args: ['run', 'build', '--prefix', 'client'], cwd: root },
  ];
}

/**
 * Run the steps until one fails. Returns { ok, failed (step name), lines (for Telegram), tail (end of the
 * failed step's output, when captured) }.
 */
export function runUpdate({ root, npm, run, log = console.log }) {
  const lines = [];
  for (const s of updateSteps({ root, npm })) {
    log(`\n> Update: ${s.name}`);
    const r = run(s.cmd, s.args, s.cwd, { capture: !!s.capture });
    const said = String(r.output || '').trim();
    if (said) log(said);
    if (r.status !== 0) {
      log(`\n> Update: ${s.name} failed, the bot keeps running the current version`);
      return { ok: false, failed: s.name, lines, tail: said.split(/\r?\n/).slice(-12).join('\n') };
    }
    lines.push(`- ${s.name}`);
    if (s.capture && said) lines.push(`  ${said.split(/\r?\n/)[0].slice(0, 200)}`);
  }
  return { ok: true, lines };
}

/** Add the steps to the /reset marker (data/reset.json), so the restarted bot can list them in Telegram. */
export function saveSteps(root, lines) {
  const file = path.join(root, 'data', 'reset.json');
  let mark;
  try { mark = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return; } // not from /reset
  fs.writeFileSync(file, JSON.stringify({ ...mark, steps: lines }));
}
