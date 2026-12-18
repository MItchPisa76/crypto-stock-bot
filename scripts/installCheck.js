// Whether npm start must run npm install in a folder: no node_modules yet, or package.json / package-lock.json
// changed since the last install (a git pull that brings a new dependency version). npm writes
// node_modules/.package-lock.json at each install, so its change time is when the last install happened.
import fs from 'node:fs';
import path from 'node:path';

const changedAt = (file) => (fs.existsSync(file) ? fs.statSync(file).mtimeMs : 0);

export function needsInstall(dir) {
  const installed = path.join(dir, 'node_modules', '.package-lock.json');
  if (!fs.existsSync(path.join(dir, 'node_modules')) || !fs.existsSync(installed)) return true;
  const wanted = Math.max(changedAt(path.join(dir, 'package.json')), changedAt(path.join(dir, 'package-lock.json')));
  return changedAt(installed) < wanted;
}
