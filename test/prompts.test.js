import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseNodes, importsOf, testsFor, promptFor, linkArchitecture, build } from '../scripts/prompts.mjs';

const MD = `\`\`\`mermaid
flowchart TD
  TRADER["[CORE-TRADER] Trader"]
  P_TG["[PLUGIN-TELEGRAM] Telegram"]
  click TRADER "https://example/src/trader.js"
\`\`\`
| Node ID | Path | Responsibilities | Dependencies |
|---|---|---|---|
| \`[CORE-TRADER]\` | [src/trader.js](src/trader.js) | Runs \`assets\`. | CORE-RISK |
| \`[PLUGIN-TELEGRAM]\` | [src/plugins/notify-telegram](src/plugins/notify-telegram) | Alerts. | CORE-TRADER (status), PM-API |
`;

test('reads the boxes, their paths and the dependencies that are boxes', () => {
  const nodes = parseNodes(MD);
  assert.deepEqual(nodes.map((n) => [n.id, n.paths, n.depIds]), [
    ['CORE-TRADER', ['src/trader.js'], []],
    ['PLUGIN-TELEGRAM', ['src/plugins/notify-telegram'], ['CORE-TRADER']],
  ]);
});

test('a box\'s tests: inside its folder, or importing one of its files', () => {
  assert.deepEqual(importsOf('test/a.test.js', "import x from '../src/trader.js'\nconst y = await import('../src/plugins/notify-telegram/update.js')"), ['src/trader.js', 'src/plugins/notify-telegram/update.js']);
  const files = [
    { file: 'test/trader.test.js', imports: ['src/trader.js'] },
    { file: 'test/other.test.js', imports: ['src/traderHandle.js'] },
    { file: 'src/plugins/notify-telegram/test/t.test.js', imports: [] },
  ];
  const [trader, tg] = parseNodes(MD);
  assert.deepEqual(testsFor(trader, files), ['test/trader.test.js'], 'a file with a similar name does not count');
  assert.deepEqual(testsFor(tg, files), ['src/plugins/notify-telegram/test/t.test.js']);
});

test('the prompt names the files, neighbours and tests', () => {
  const nodes = parseNodes(MD);
  const p = promptFor(nodes[0], nodes, ['test/trader.test.js']);
  assert.match(p, /Work only on \[CORE-TRADER\] \(src\/trader\.js\)/);
  assert.match(p, /Task: <write the change here>/);
  assert.match(p, /Used by: PLUGIN-TELEGRAM/);
  assert.match(p, /node --test test\/trader\.test\.js/);
  assert.match(promptFor(nodes[1], nodes, []), /It uses: CORE-TRADER \(src\/trader\.js\)/);
});

test('links the table IDs and the diagram clicks to the prompts, the same way twice', () => {
  const once = linkArchitecture(MD);
  assert.match(once, /click TRADER "https:\/\/github\.com\/.+\/docs\/prompts\.md#core-trader"/);
  assert.match(once, /^\| \[`\[PLUGIN-TELEGRAM\]`\]\(docs\/prompts\.md#plugin-telegram\) \|/m);
  assert.equal(linkArchitecture(once), once);
  assert.equal(parseNodes(once).length, 2);
});

test('docs/prompts.md and ARCHITECTURE.md are up to date (else: npm run prompts)', () => {
  const out = build();
  assert.equal(fs.readFileSync(out.archFile, 'utf8'), out.arch);
  assert.equal(fs.readFileSync(out.promptsFile, 'utf8'), out.prompts);
});
