import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { addressProblems, schemaUrl, recap, envLines, GPT_INSTRUCTIONS } from '../ui/text.js';

test('addressProblems: ChatGPT needs https on port 443, reachable from outside', () => {
  assert.deepEqual(addressProblems('https://bot.example.com'), []);
  assert.match(addressProblems('https://bot.example.com:1010').join(' '), /port 443.*port 1010/);
  assert.match(addressProblems('http://bot.example.com').join(' '), /https/);
  assert.match(addressProblems('http://localhost:3000').join(' '), /this computer only/);
});

test('schema address, recap and terminal lines', () => {
  assert.equal(schemaUrl('https://b.com'), 'https://b.com/api/ai/openapi?server=https%3A%2F%2Fb.com');
  assert.equal(recap({ status: {} }), null);
  assert.match(recap({ status: { aiResearch: { hasKey: false } } }), /No AI key/);
  assert.match(recap({ status: { aiResearch: { hasKey: true, createdAt: 1, lastUsedAt: null } } }), /not used/);
  assert.deepEqual(envLines('https://b.com', ''), ['BOT_URL=https://b.com', 'BOT_AI_KEY=<your AI key>']);
});

test('the GPT instructions in the docs are the same as the dialog\'s Copy instructions', () => {
  const doc = fs.readFileSync(new URL('../../../../docs/ai-research.md', import.meta.url), 'utf8');
  assert.ok(doc.includes(GPT_INSTRUCTIONS));
  assert.ok(GPT_INSTRUCTIONS.length < 8000); // the GPT editor's limit
});
