import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { handleMessage, serve, TOOLS } from '../mcp.js';

const bot = {
  account: async () => ({ mode: 'auto' }),
  strategies: async () => ({ strategies: [] }),
  trades: async (a) => ({ asked: a }),
  backtest: async (a) => { if (!a.asset) throw new Error('Unknown asset'); return { rows: [] }; },
};

test('initialize, tools/list (no code in the list), ping, unknown method', async () => {
  const init = await handleMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } }, bot);
  assert.equal(init.result.protocolVersion, '2025-03-26');
  assert.deepEqual(init.result.capabilities, { tools: {} });
  const list = await handleMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, bot);
  assert.deepEqual(list.result.tools.map((t) => t.name), TOOLS.map((t) => t.name));
  assert.equal(list.result.tools[0].run, undefined);
  assert.deepEqual((await handleMessage({ jsonrpc: '2.0', id: 3, method: 'ping' }, bot)).result, {});
  assert.equal((await handleMessage({ jsonrpc: '2.0', id: 4, method: 'nope' }, bot)).error.code, -32601);
  assert.equal(await handleMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }, bot), null);
});

test('tools/call: the answer as text; a bot error comes back as a tool error the model can read', async () => {
  const ok = await handleMessage({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'list_trades', arguments: { asset: 'x:A', limit: 5 } } }, bot);
  assert.deepEqual(JSON.parse(ok.result.content[0].text), { asked: { asset: 'x:A', limit: 5 } });
  const bad = await handleMessage({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'run_backtest', arguments: {} } }, bot);
  assert.equal(bad.result.isError, true);
  assert.equal(bad.result.content[0].text, 'Unknown asset');
  assert.equal((await handleMessage({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'nope' } }, bot)).error.code, -32602);
});

test('serve: one JSON message per line in and out', async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  const lines = serve({ bot, input, output });
  const got = new Promise((r) => output.once('data', (d) => r(String(d))));
  input.write('{"jsonrpc":"2.0","id":9,"method":"tools/call","params":{"name":"get_account"}}\n');
  const answer = JSON.parse(await got);
  assert.equal(answer.id, 9);
  assert.deepEqual(JSON.parse(answer.result.content[0].text), { mode: 'auto' });
  lines.close();
});
