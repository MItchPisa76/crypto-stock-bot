/**
 * Asks Gemini for a JSON answer, with plain fetch (no extra packages). Used by the research script.
 * Request: generateContent of the Gemini API (still fully supported; Google recommends its newer Interactions
 * API for new work, so this is the place to change if generateContent is ever retired).
 * Model names change often: GEMINI_MODEL (or --model) picks another one, and a model Gemini does not know
 * gets an error that lists the Flash models this key can use.
 */

const BASE = 'https://generativelanguage.googleapis.com/v1beta';

export const PROVIDERS = {
  gemini: { keyEnv: 'GEMINI_API_KEY', modelEnv: 'GEMINI_MODEL', model: 'gemini-3.6-flash' },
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

/** The provider to use: the asked one (only gemini exists), else gemini when its key is set. */
export function pickProvider(asked, env = process.env) {
  if (asked) {
    if (!PROVIDERS[asked]) throw new Error(`--provider must be ${Object.keys(PROVIDERS).join(' or ')}`);
    return asked;
  }
  const found = Object.keys(PROVIDERS).find((p) => env[PROVIDERS[p].keyEnv]);
  if (!found) throw new Error('No AI key: set GEMINI_API_KEY in .env (a free key from Google AI Studio, aistudio.google.com).');
  return found;
}

/** The Flash models a key may call with generateContent, from Gemini's model list ([] when it cannot be read). */
export async function flashModels(apiKey, fetch = globalThis.fetch) {
  try {
    const res = await fetch(`${BASE}/models?pageSize=1000`, { headers: { 'x-goog-api-key': apiKey } });
    if (!res.ok) return [];
    const data = await res.json();
    return (data?.models || [])
      .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map((m) => String(m.name || '').replace(/^models\//, ''))
      .filter((n) => n.includes('flash'));
  } catch {
    return [];
  }
}

/** A failed answer in plain words: too many requests (free limits) and an unknown model said apart. */
async function failure(res, data, name, apiKey, fetch) {
  const said = data?.error?.message || `HTTP ${res.status}`;
  if (res.status === 429) {
    return new Error(`Gemini ${name}: too many requests (${said}). The free tier allows only a few requests a minute and a day: wait a minute, or try fewer --rounds / --per-round. The limits of your key are in Google AI Studio.`);
  }
  if (res.status === 404) {
    const models = await flashModels(apiKey, fetch);
    const hint = models.length ? ` Flash models your key can use: ${models.join(', ')}. Set one in GEMINI_MODEL or --model.` : ' Set another model in GEMINI_MODEL or --model.';
    return new Error(`Gemini does not know the model "${name}" (${said}).${hint}`);
  }
  return new Error(`Gemini ${name}: ${said}`);
}

/**
 * ask(system, prompt) -> the parsed JSON object.
 * @param provider 'gemini'
 */
export function makeLlm({ provider = 'gemini', apiKey, model, fetch = globalThis.fetch }) {
  const p = PROVIDERS[provider];
  if (!p) throw new Error(`Unknown AI provider "${provider}"`);
  if (!apiKey) throw new Error(`Set ${p.keyEnv} in .env first`);
  const name = model || p.model;
  return {
    provider, model: name,
    async ask(system, prompt) {
      const res = await fetch(`${BASE}/models/${encodeURIComponent(name)}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json' },
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw await failure(res, data, name, apiKey, fetch);
      const text = (data?.candidates?.[0]?.content?.parts || []).map((x) => x.text || '').join('');
      return jsonFrom(text);
    },
  };
}
