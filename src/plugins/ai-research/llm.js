/**
 * Asks Gemini or OpenAI for a JSON answer, with plain fetch (no extra packages). Used by the research script.
 * The model names change often: GEMINI_MODEL / OPENAI_MODEL (or --model) pick another one.
 */

export const PROVIDERS = {
  gemini: { keyEnv: 'GEMINI_API_KEY', modelEnv: 'GEMINI_MODEL', model: 'gemini-3.6-flash' },
  openai: { keyEnv: 'OPENAI_API_KEY', modelEnv: 'OPENAI_MODEL', model: 'gpt-5.4-mini' },
};

/** The first JSON object in a text (models sometimes wrap it in ```json fences). Throws when there is none. */
export function jsonFrom(text) {
  const s = String(text || '');
  try { return JSON.parse(s); } catch { /* look inside */ }
  const from = s.indexOf('{');
  const to = s.lastIndexOf('}');
  if (from >= 0 && to > from) {
    try { return JSON.parse(s.slice(from, to + 1)); } catch { /* below */ }
  }
  throw new Error(`The AI did not answer with JSON: ${s.slice(0, 200)}`);
}

/** The provider to use: the asked one, else the one whose key is set (Gemini first). */
export function pickProvider(asked, env = process.env) {
  if (asked) {
    if (!PROVIDERS[asked]) throw new Error(`--provider must be ${Object.keys(PROVIDERS).join(' or ')}`);
    return asked;
  }
  const found = Object.keys(PROVIDERS).find((p) => env[PROVIDERS[p].keyEnv]);
  if (!found) throw new Error('No AI key: set GEMINI_API_KEY or OPENAI_API_KEY in .env (Google AI Studio or platform.openai.com).');
  return found;
}

async function readAnswer(res, name) {
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${name}: ${data?.error?.message || `HTTP ${res.status}`}`);
  return data;
}

/**
 * ask(system, prompt) -> the parsed JSON object.
 * @param provider 'gemini' | 'openai'
 */
export function makeLlm({ provider, apiKey, model, fetch = globalThis.fetch }) {
  const p = PROVIDERS[provider];
  if (!p) throw new Error(`Unknown AI provider "${provider}"`);
  if (!apiKey) throw new Error(`Set ${p.keyEnv} in .env first`);
  const name = model || p.model;

  if (provider === 'gemini') {
    return {
      provider, model: name,
      async ask(system, prompt) {
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(name)}:generateContent`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: system }] },
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: 'application/json' },
          }),
        });
        const data = await readAnswer(res, `Gemini ${name}`);
        const text = (data?.candidates?.[0]?.content?.parts || []).map((x) => x.text || '').join('');
        return jsonFrom(text);
      },
    };
  }
  return {
    provider, model: name,
    async ask(system, prompt) {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          model: name,
          messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }],
          response_format: { type: 'json_object' },
        }),
      });
      const data = await readAnswer(res, `OpenAI ${name}`);
      return jsonFrom(data?.choices?.[0]?.message?.content);
    },
  };
}
