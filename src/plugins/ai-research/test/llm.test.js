import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeLlm, jsonFrom, pickProvider } from '../llm.js';

function fakeFetch(answer, status = 200) {
  const calls = [];
  const fetch = async (url, init) => { calls.push({ url, init, body: JSON.parse(init.body) }); return { ok: status < 400, status, json: async () => answer }; };
  return { fetch, calls };
}

test('Gemini: key in a header, system text apart, JSON asked; the answer parsed', async () => {
  const { fetch, calls } = fakeFetch({ candidates: [{ content: { parts: [{ text: '{"candidates":[]' }, { text: ',"done":true}' }] } }] });
  const llm = makeLlm({ provider: 'gemini', apiKey: 'g-key', model: 'gem-x', fetch });
  assert.deepEqual(await llm.ask('sys', 'hi'), { candidates: [], done: true });
  assert.match(calls[0].url, /\/models\/gem-x:generateContent$/);
  assert.equal(calls[0].init.headers['x-goog-api-key'], 'g-key');
  assert.equal(calls[0].body.systemInstruction.parts[0].text, 'sys');
  assert.equal(calls[0].body.generationConfig.responseMimeType, 'application/json');
});

test('OpenAI: bearer key, json_object answer', async () => {
  const { fetch, calls } = fakeFetch({ choices: [{ message: { content: '```json\n{"done":true}\n```' } }] });
  const llm = makeLlm({ provider: 'openai', apiKey: 'o-key', fetch });
  assert.deepEqual(await llm.ask('sys', 'hi'), { done: true });
  assert.equal(calls[0].url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(calls[0].init.headers.authorization, 'Bearer o-key');
  assert.deepEqual(calls[0].body.response_format, { type: 'json_object' });
  assert.equal(calls[0].body.messages[0].role, 'system');
});

test('errors in plain words', async () => {
  const { fetch } = fakeFetch({ error: { message: 'model not found' } }, 404);
  await assert.rejects(makeLlm({ provider: 'openai', apiKey: 'k', model: 'm', fetch }).ask('s', 'p'), /OpenAI m: model not found/);
  assert.throws(() => makeLlm({ provider: 'gemini' }), /GEMINI_API_KEY/);
  assert.throws(() => jsonFrom('no json here'), /did not answer with JSON/);
});

test('pickProvider: the asked one, else the one with a key, Gemini first', () => {
  assert.equal(pickProvider('openai', {}), 'openai');
  assert.equal(pickProvider(null, { OPENAI_API_KEY: 'x' }), 'openai');
  assert.equal(pickProvider(null, { OPENAI_API_KEY: 'x', GEMINI_API_KEY: 'y' }), 'gemini');
  assert.throws(() => pickProvider(null, {}), /GEMINI_API_KEY or OPENAI_API_KEY/);
  assert.throws(() => pickProvider('claude', {}), /--provider/);
});
