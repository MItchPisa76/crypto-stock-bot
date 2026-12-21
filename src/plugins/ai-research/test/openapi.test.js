import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openApiSpec, serverOf, PLACEHOLDER } from '../openapi.js';

test('serverOf keeps only the scheme, host and port of an http(s) address', () => {
  assert.equal(serverOf('https://bot.example.com/x?y=1'), 'https://bot.example.com');
  assert.equal(serverOf('https://bot.example.com:1010'), 'https://bot.example.com:1010');
  assert.equal(serverOf('javascript:alert(1)'), PLACEHOLDER);
  assert.equal(serverOf(''), PLACEHOLDER);
});

test('the spec fits a GPT: every operation has an id and a description under 300 characters, bearer key auth', () => {
  const spec = openApiSpec('https://bot.example.com');
  assert.equal(spec.servers[0].url, 'https://bot.example.com');
  assert.deepEqual(spec.components.securitySchemes.aiKey, { type: 'http', scheme: 'bearer' });
  const ops = Object.values(spec.paths).flatMap((p) => Object.values(p));
  assert.deepEqual(ops.map((o) => o.operationId), ['getAccount', 'listStrategies', 'listTrades', 'runBacktest', 'getTestProfile', 'updateTestProfile', 'getBacktest']);
  for (const o of ops) assert.ok(o.description.length < 300, o.operationId);
  assert.ok(Object.keys(spec.paths).every((p) => p.startsWith('/api/ai/')));
  const posts = Object.entries(spec.paths).filter(([, p]) => p.post).map(([path]) => path);
  assert.deepEqual(posts, ['/api/ai/backtest', '/api/ai/profile']); // a backtest (saves nothing) and the AI's own test profile
});
