// Whether npm start must build the dashboard again: no build yet, or a dashboard source is newer than the build.
// Plugins' dashboard parts (src/plugins/*/ui) are built into the dashboard too, so a change there counts.
import fs from 'node:fs';
import path from 'node:path';

/** The newest change time of the files under `dir` (node_modules and dist left out); 0 when it does not exist. */
export function newest(dir) {
  if (!fs.existsSync(dir)) return 0;
  let t = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === 'dist') continue;
    const p = path.join(dir, e.name);
    t = Math.max(t, e.isDirectory() ? newest(p) : fs.statSync(p).mtimeMs);
  }
  return t;
}

export function needsBuild(root) {
  const dist = path.join(root, 'client', 'dist', 'index.html');
  if (!fs.existsSync(dist)) return true;
  const sources = Math.max(newest(path.join(root, 'client', 'src')), newest(path.join(root, 'src', 'plugins')));
  return fs.statSync(dist).mtimeMs < sources;
}
