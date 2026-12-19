import fs from 'node:fs';
import path from 'node:path';

/**
 * Cancel account keeps the account's files: its folder <dir>/<id> moves to <dir>/cancelled/<id>-<time>, so the
 * owner can bring it back (move it back and add the email to accounts.json) and the same email can register a
 * new, empty account. Returns the new folder, or null when there was none.
 */
export function setAside(dir, account, now = new Date()) {
  const from = path.join(dir, account.id);
  if (!fs.existsSync(from)) return null;
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const to = path.join(dir, 'cancelled', `${account.id}-${stamp}`);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.renameSync(from, to);
  return to;
}
