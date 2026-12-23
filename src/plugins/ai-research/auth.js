/**
 * The check in front of every /api/ai/ route: `Authorization: Bearer <key>` must be this bot's AI key
 * (keys.js). Wrong keys are counted per caller and refused for a minute after a few, so a key cannot be guessed;
 * every caller also has a cap on requests per minute.
 */

/** The key from `Authorization: Bearer <key>`, or ''. */
export function bearerOf(req) {
  const m = /^Bearer\s+(\S+)$/i.exec(String(req.headers?.authorization || ''));
  return m ? m[1] : '';
}

/** A counter of events per caller in a sliding window. hit(who) -> true while under `max`. */
export function windowCounter({ max, windowMs = 60_000, now = () => Date.now() }) {
  const hits = new Map();
  return {
    count(who) {
      const t = now();
      const list = (hits.get(who) || []).filter((x) => t - x < windowMs);
      hits.set(who, list);
      return list.length;
    },
    add(who) {
      const list = hits.get(who) || [];
      list.push(now());
      hits.set(who, list);
    },
    max,
  };
}

const LOOPBACK = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];

/**
 * Who is calling, to count requests: the address, or X-Forwarded-For when the request comes from this computer
 * (the accounts gateway sets it; from anywhere else it could be made up, so it is not read).
 */
export function callerOf(req) {
  const ip = String(req.ip || req.socket?.remoteAddress || 'local');
  const forwarded = String(req.headers?.['x-forwarded-for'] || '').split(',')[0].trim();
  return LOOPBACK.includes(ip) && forwarded ? forwarded : ip;
}

/** Express middleware. `keys` = KeyStore. */
export function requireAiKey(keys, { maxBad = 5, maxCalls = 60, now } = {}) {
  const bad = windowCounter({ max: maxBad, now });
  const calls = windowCounter({ max: maxCalls, now });
  return (req, res, next) => {
    const who = callerOf(req);
    if (bad.count(who) >= bad.max || calls.count(who) >= calls.max) {
      res.set?.('Retry-After', '60');
      return res.status(429).json({ success: false, message: 'Too many requests: wait a minute and try again.' });
    }
    calls.add(who);
    if (!keys.view().hasKey) return res.status(401).json({ success: false, message: 'AI access is off: create a key in the ai-research plugin\'s Settings dialog (Plugins tab).' });
    if (!keys.check(bearerOf(req))) {
      bad.add(who);
      return res.status(401).json({ success: false, message: 'Wrong or missing AI key (Authorization: Bearer <key>).' });
    }
    next();
  };
}
