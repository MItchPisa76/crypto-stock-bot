#!/usr/bin/env node
// Builds docs/prompts.md: one ready-to-paste prompt for Claude per box of ARCHITECTURE.md, so a change to one
// box starts with only the files, neighbours and tests it needs (less reading = a cheaper, faster job).
// Everything comes from ARCHITECTURE.md's table (ID, paths, responsibilities, dependencies) and from the
// imports in the test files. It also points the diagram's clicks and the table's IDs at those prompts.
//   npm run prompts          write docs/prompts.md and the links in ARCHITECTURE.md
//   npm run prompts -- --check   only check that both are up to date (exit 1 if not)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO_URL = 'https://github.com/MItchPisa76/crypto-stock-bot/blob/main';
export const PROMPTS_FILE = 'docs/prompts.md';

export const anchorOf = (id) => id.toLowerCase();

/** The table rows of ARCHITECTURE.md: { id, paths, about, deps (as written), depIds }. */
export function parseNodes(md) {
  const rows = md.split('\n').filter((l) => /^\| \[?`\[[A-Z0-9-]+\]`/.test(l));
  const nodes = rows.map((l) => {
    const cells = l.split(/(?<!\\)\|/).slice(1, -1).map((c) => c.trim());
    const id = cells[0].match(/`\[([A-Z0-9-]+)\]`/)[1];
    const paths = [...cells[1].matchAll(/\]\(([^)]+)\)/g)].map((m) => m[1]);
    return { id, paths, about: cells[2], deps: cells[3] || '' };
  });
  const ids = new Set(nodes.map((n) => n.id));
  for (const n of nodes) n.depIds = [...new Set((n.deps.match(/[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*/g) || []).filter((d) => ids.has(d) && d !== n.id))];
  return nodes;
}

/** Import paths of a test file, as paths from the repository root. */
export function importsOf(file, text) {
  const specs = [...text.matchAll(/(?:from\s+|import\s*\(\s*|import\s+)['"](\.{1,2}\/[^'"]+)['"]/g)].map((m) => m[1]);
  return specs.map((s) => path.posix.normalize(path.posix.join(path.posix.dirname(file), s)));
}

const inside = (file, p) => file === p || file.startsWith(`${p.replace(/\/$/, '')}/`);

/** The tests of a box: test files kept inside its paths, and the ones that import a file of it. */
export function testsFor(node, testFiles) {
  return testFiles.filter((t) => node.paths.some((p) => inside(t.file, p) || t.imports.some((i) => inside(i, p)))).map((t) => t.file).sort();
}

function listTests(root) {
  const dirs = ['test', ...fs.readdirSync(path.join(root, 'src/plugins')).map((d) => `src/plugins/${d}/test`)];
  const files = [];
  for (const d of dirs) {
    if (!fs.existsSync(path.join(root, d))) continue;
    for (const f of fs.readdirSync(path.join(root, d))) if (f.endsWith('.test.js')) files.push(`${d}/${f}`);
  }
  return files.sort().map((file) => ({ file, imports: importsOf(file, fs.readFileSync(path.join(root, file), 'utf8')) }));
}

/** The prompt for one box. */
export function promptFor(node, nodes, tests) {
  const byId = Object.fromEntries(nodes.map((n) => [n.id, n]));
  const where = (id) => `${id} (${byId[id].paths.join(', ')})`;
  const users = nodes.filter((n) => n.depIds.includes(node.id)).map((n) => n.id);
  const lines = [
    `Work only on [${node.id}] (${node.paths.join(', ')}).`,
    `What it does: ${node.about.replace(/`/g, '')}`,
    '',
    'Task: <write the change here>',
    '',
    'Keep the job small and cheap:',
    `- Follow the rules at the top of CLAUDE.md. Read only the files under ${node.paths.join(', ')}; do not explore the rest of the repository.`,
    node.depIds.length ? `- It uses: ${node.depIds.map(where).join('; ')}. Look up only what you need there (grep for the name), do not read them whole.` : '- It uses no other box.',
    users.length ? `- Used by: ${users.join(', ')}. Check them only if you change what this box exports or answers.` : '- No other box imports it.',
    tests.length ? `- Tests to run before each commit: node --test ${tests.join(' ')}` : '- No test covers it yet: say so, and run the tests of anything else you change.',
    '  plus any other test that imports a file you change (grep). Not the whole suite.',
    '- If the task needs another box, name it and say why before changing it.',
    `- Docs: if behaviour changes, update this box's lines in README.md, CLAUDE.md and docs/plugins.md; if its imports change, its row in ARCHITECTURE.md, then npm run prompts.`,
  ];
  return lines.join('\n');
}

export function renderPrompts(nodes, testsById) {
  const out = [
    '# Prompts per box',
    '',
    'One prompt per box of [ARCHITECTURE.md](../ARCHITECTURE.md): copy it (the copy button on the block), write the task',
    'in place of `<write the change here>` and send it to Claude. It names the only files to read, the neighbours,',
    'and the tests to run, so the job needs less reading. Made by `npm run prompts` from ARCHITECTURE.md and the',
    'imports of the tests; do not edit by hand.',
    '',
  ];
  for (const n of nodes) out.push(`## ${n.id}`, '', '```text', promptFor(n, nodes, testsById[n.id] || []), '```', '');
  return out.join('\n');
}

/** ARCHITECTURE.md with each table ID linked to its prompt and each diagram click opening it. */
export function linkArchitecture(md) {
  const varToId = {};
  for (const m of md.matchAll(/^\s+([A-Z_0-9]+)\["\[([A-Z0-9-]+)\]/gm)) varToId[m[1]] = m[2];
  return md
    .replace(/^\| \[?`\[([A-Z0-9-]+)\]`\]?(?:\([^)]*\))? \|/gm, (_, id) => `| [\`[${id}]\`](${PROMPTS_FILE}#${anchorOf(id)}) |`)
    .replace(/^(\s+click )([A-Z_0-9]+) "[^"]*"/gm, (all, head, v) => (varToId[v] ? `${head}${v} "${REPO_URL}/${PROMPTS_FILE}#${anchorOf(varToId[v])}"` : all));
}

export function build(root = ROOT) {
  const archFile = path.join(root, 'ARCHITECTURE.md');
  const arch = fs.readFileSync(archFile, 'utf8');
  const nodes = parseNodes(arch);
  const tests = listTests(root);
  const testsById = Object.fromEntries(nodes.map((n) => [n.id, testsFor(n, tests)]));
  return { archFile, arch: linkArchitecture(arch), promptsFile: path.join(root, PROMPTS_FILE), prompts: renderPrompts(nodes, testsById) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = build();
  const stale = [[out.archFile, out.arch], [out.promptsFile, out.prompts]].filter(([f, text]) => !fs.existsSync(f) || fs.readFileSync(f, 'utf8') !== text);
  if (process.argv.includes('--check')) {
    if (stale.length) { console.error(`Out of date: ${stale.map(([f]) => path.relative(ROOT, f)).join(', ')}. Run npm run prompts.`); process.exit(1); }
    console.log('Prompts are up to date.');
  } else {
    for (const [f, text] of stale) fs.writeFileSync(f, text);
    console.log(stale.length ? `Written: ${stale.map(([f]) => path.relative(ROOT, f)).join(', ')}` : 'Prompts were already up to date.');
  }
}
