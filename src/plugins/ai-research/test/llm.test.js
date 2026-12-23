import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeLlm, jsonFrom, pickProvider, flashModels } from '../llm.js';

/** A fake fetch: generateContent gets `answer` with `status`; the model list gets `models`. */
function fakeFetch(answer, status = 200, models = null) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url, init, body: init.body ? JSON.parse(init.body) : null });
    if (url.includes('/models?')) return { ok: !!models, status: models ? 200 : 403, json: async () => ({ models }) };
    return { ok: status < 400, status, json: async () => answer };
  };
  return { fetch, calls };
}

test('Gemini: key in a header, system text apart, JSON asked; the answer parsed', async () => {
  const { fetch, calls } = fakeFetch({ candidates: [{ content: { parts: [{ text: '{"candidates":[]' }, { text: ',"done":true}' }] } }] });
  const llm = makeLlm({ provider: 'gemini', apiKey: 'g-key', model: 'gem-x', fetch });
  assert.deepEqual(await llm.ask('sys', 'hi'), { candidates: [], done: true });
  assert.equal(calls[0].url, 'https://generativelanguage.googleapis.com/v1beta/models/gem-x:generateContent');
  assert.equal(calls[0].init.headers['x-goog-api-key'], 'g-key');
  assert.equal(calls[0].body.systemInstruction.parts[0].text, 'sys');
  assert.equal(calls[0].body.contents[0].parts[0].text, 'hi');
  assert.equal(calls[0].body.generationConfig.responseMimeType, 'application/json');
});

test('errors in plain words', async () => {
  const { fetch } = fakeFetch({ error: { message: 'bad request' } }, 400);
  await assert.rejects(makeLlm({ apiKey: 'k', model: 'm', fetch }).ask('s', 'p'), /Gemini m: bad request/);
  assert.throws(() => makeLlm({ provider: 'gemini' }), /GEMINI_API_KEY/);
  assert.throws(() => jsonFrom('no json here'), /did not answer with JSON/);
});

test('too many requests: says the free tier has small limits and what to do', async () => {
  const { fetch } = fakeFetch({ error: { message: 'Resource exhausted' } }, 429);
  await assert.rejects(makeLlm({ apiKey: 'k', model: 'm', fetch }).ask('s', 'p'), /too many requests.*free tier.*--rounds/);
});

test('an unknown model: lists the Flash models the key can use', async () => {
  const models = [
    { name: 'models/gemini-9-flash', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-9-pro', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-embed-flash', supportedGenerationMethods: ['embedContent'] },
  ];
  const { fetch, calls } = fakeFetch({ error: { message: 'not found' } }, 404, models);
  await assert.rejects(makeLlm({ apiKey: 'k', model: 'old', fetch }).ask('s', 'p'), /does not know the model "old".*gemini-9-flash\. Set one in GEMINI_MODEL/);
  assert.equal(calls[1].init.headers['x-goog-api-key'], 'k');
  const none = fakeFetch({ error: { message: 'not found' } }, 404, null); // the list cannot be read either
  await assert.rejects(makeLlm({ apiKey: 'k', model: 'old', fetch: none.fetch }).ask('s', 'p'), /Set another model in GEMINI_MODEL/);
  assert.deepEqual(await flashModels('k', async () => { throw new Error('offline'); }), []);
});

test('pickProvider: gemini when asked or when its key is set; nothing else', () => {
  assert.equal(pickProvider('gemini', {}), 'gemini');
  assert.equal(pickProvider(null, { GEMINI_API_KEY: 'y' }), 'gemini');
  assert.throws(() => pickProvider(null, {}), /GEMINI_API_KEY/);
  assert.throws(() => pickProvider('openai', {}), /--provider must be gemini/);
});
