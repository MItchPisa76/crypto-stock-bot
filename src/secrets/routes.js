import express from 'express';
import config from '../config.js';
import logger from '../logger.js';
import { serviceById, fieldByEnv } from './catalog.js';
import {
  createSecrets, exportToEnv, getStore, removeValue, saveValue, servicesView, sourceOf, unlockSecrets,
} from './index.js';
import { testService } from './testers.js';
import { redact } from './redact.js';
import { MIN_PASSWORD } from './store.js';
import { getVenue } from '../brokers/index.js';

const LOOPBACK = ['127.0.0.1', 'localhost', '::1'];
export const isLoopback = (host) => LOOPBACK.includes(String(host || '').toLowerCase());

/** Simple per-address limit: at most `max` calls in `windowMs`. */
export function rateLimit({ max, windowMs = 60_000, now = () => Date.now() }) {
  const hits = new Map();
  return (req, res, next) => {
    const key = req.ip || 'local';
    const t = now();
    const list = (hits.get(key) || []).filter(x => t - x < windowMs);
    if (list.length >= max) {
      res.set('Retry-After', String(Math.ceil(windowMs / 1000)));
      return res.status(429).json({ success: false, message: 'Too many attempts: wait a minute and try again' });
    }
    list.push(t);
    hits.set(key, list);
    next();
  };
}

/**
 * Cross-site request protection: a browser request must come from the dashboard itself.
 * - An Origin header must be one of the dashboard's own addresses.
 * - Sec-Fetch-Site, when the browser sends it, must be same-origin (or none: typed by hand).
 * - A POST must be JSON (a plain HTML form on another site cannot send JSON without asking first).
 */
export function originCheck(allowed) {
  return (req, res, next) => {
    const origin = req.get('Origin');
    if (origin && !allowed.includes(origin)) return res.status(403).json({ success: false, message: 'Blocked: this request came from another website' });
    const site = req.get('Sec-Fetch-Site');
    if (site && !['same-origin', 'none'].includes(site)) return res.status(403).json({ success: false, message: 'Blocked: this request came from another website' });
    if (req.method !== 'GET' && !req.is('application/json')) return res.status(415).json({ success: false, message: 'Send JSON' });
    next();
  };
}

/** The dashboard token, read on every call (it can be changed in the Configuration section of the Settings tab). */
export function requireToken(req, res, next) {
  const token = config.server.token;
  if (!token || req.get('X-Auth-Token') === token) return next();
  res.status(401).json({ success: false, message: 'Unauthorized' });
}

/**
 * The Configuration section (Settings tab)'s API. Every route checks the origin and the dashboard token; writes are refused
 * when the dashboard listens on a non-local address without a token, and are rate-limited.
 *
 * @param trader       for the per-platform paper / real money switch (setVenueLive, live)
 * @param testers      service id -> read-only check (see testers.js)
 * @param onApplied    called after a value changed, with the env names (the server refreshes live services)
 */
export function secretsRouter({ trader, testers, host = config.server.host, allowedOrigins, envFile = '.env', demo = config.demo, onApplied = () => {}, now } = {}) {
  const r = express.Router();
  const restartNeeded = new Set();
  let started = false;

  r.use(['/secrets', '/platforms'], originCheck(allowedOrigins), requireToken);
  const writeLimit = rateLimit({ max: 30, now });
  const passwordLimit = rateLimit({ max: 5, now });
  const notRemote = (req, res, next) => {
    if (!isLoopback(host) && !config.server.token) {
      return res.status(403).json({ success: false, message: 'The dashboard is reachable from other computers (HOST is not localhost). Set DASHBOARD_TOKEN in .env and restart before saving keys here.' });
    }
    next();
  };

  const store = () => getStore();
  const fail = (res, err, status = 400) => res.status(status).json({ success: false, message: err.message });

  function platformView(venue) {
    const live = trader.live;
    const open = Object.values(live.positions || {}).filter(p => (p.venue || String(p.symbol).split(':')[0]) === venue).length;
    return {
      venue,
      confirm: trader.venueConfirmText ? trader.venueConfirmText(venue) : venue,
      mode: live.isVenueLive(venue) ? 'real' : 'paper',
      liveTrading: !!live.opts.enabled,
      sandbox: !!live.opts.sandbox,
      blocked: live.isVenueLive(venue) ? null : live.venueBlockedReason(venue),
      openReal: open,
    };
  }

  function view() {
    const s = store();
    return {
      state: s.state,
      demo,
      memoryOnly: s.memoryOnly,
      minPassword: MIN_PASSWORD,
      canSave: isLoopback(host) || !!config.server.token,
      remote: !isLoopback(host),
      restartNeeded: [...restartNeeded],
      services: servicesView().map(sv => ({ ...sv, platform: sv.platform ? platformView(sv.platform) : null })),
    };
  }

  const applied = (names) => {
    for (const n of names) if (started && fieldByEnv(n)?.apply === 'restart') restartNeeded.add(n);
    onApplied(names);
  };

  r.get('/secrets', (req, res) => res.json(view()));

  r.post('/secrets/create', passwordLimit, notRemote, (req, res) => {
    try {
      const { password, confirm } = req.body || {};
      if (typeof password !== 'string' || password !== confirm) throw new Error('The two passwords are not the same');
      createSecrets(password);
      logger.info('Secrets file created');
      res.json({ success: true, ...view() });
    } catch (err) { fail(res, err); }
  });

  r.post('/secrets/unlock', passwordLimit, (req, res) => {
    try {
      const password = req.body?.password;
      if (typeof password !== 'string' || !password) throw new Error('Enter the master password');
      unlockSecrets(password);
      applied(store().names());
      logger.info('Secrets unlocked from the dashboard');
      res.json({ success: true, ...view() });
    } catch (err) {
      logger.warn('Secrets unlock failed');
      fail(res, err, err.code === 'WRONG_PASSWORD' ? 401 : 400);
    }
  });

  r.post('/secrets/save', writeLimit, notRemote, (req, res) => {
    try {
      const env = String(req.body?.env || '');
      if (!fieldByEnv(env)) throw new Error('Unknown setting');
      const field = saveValue(env, req.body?.value);
      applied([env]);
      logger.info(`Configuration: ${env} saved`); // the name only, never the value
      res.json({ success: true, field });
    } catch (err) { fail(res, err); }
  });

  r.post('/secrets/remove', writeLimit, notRemote, (req, res) => {
    try {
      const env = String(req.body?.env || '');
      const field = removeValue(env);
      applied([env]);
      logger.info(`Configuration: ${env} removed (${sourceOf(env) === 'env' ? 'the .env value applies again' : 'not set now'})`);
      res.json({ success: true, field });
    } catch (err) { fail(res, err); }
  });

  r.post('/secrets/test', writeLimit, async (req, res) => {
    const id = String(req.body?.service || '');
    const svc = serviceById(id);
    if (!svc || !svc.test) return fail(res, new Error('Unknown service'));
    const result = await testService(id, testers, { demo });
    res.json({ success: true, service: id, ...result });
  });

  // Extra buttons on a card (Webull: create a 2FA token). The result text goes through redact.
  r.post('/secrets/action', writeLimit, notRemote, async (req, res) => {
    const id = String(req.body?.service || '');
    const action = String(req.body?.action || '');
    const svc = serviceById(id);
    const known = typeof svc?.actions === 'function' ? svc.actions().map(a => a.id) : [];
    if (!known.includes(action)) return fail(res, new Error('Unknown action'));
    if (demo) return res.json({ success: true, ok: true, detail: 'Demo mode: nothing was sent.' });
    if (store().state !== 'unlocked') return fail(res, new Error('Set or unlock the master password first'));
    try {
      const r = await svc.runAction(action);
      logger.info(`Configuration: ${id} ${action}`);
      applied([]);
      res.json({ success: true, ok: !!r?.ok, detail: redact(String(r?.detail || 'Done.')) });
    } catch (err) {
      res.json({ success: true, ok: false, detail: redact(err.message) });
    }
  });

  r.post('/secrets/export', writeLimit, notRemote, (req, res) => {
    try {
      if (req.body?.confirm !== 'EXPORT') throw new Error('Type EXPORT to confirm');
      if (demo) throw new Error('Demo mode keeps values in memory only: there is nothing to export');
      const names = exportToEnv(envFile);
      logger.warn(`Configuration: ${names.length} saved value(s) written to ${envFile} as plain text`);
      res.json({ success: true, file: envFile, names });
    } catch (err) { fail(res, err); }
  });

  // Paper / real money per platform. A second lock: LIVE_TRADING=true (.env) and the asset switch are still needed.
  r.post('/platforms/live', writeLimit, notRemote, (req, res) => {
    try {
      const venue = String(req.body?.venue || '').toLowerCase();
      const on = req.body?.on === true;
      trader.setVenueLive(venue, on, req.body?.confirm);
      res.json({ success: true, platform: platformView(venue) });
    } catch (err) { fail(res, err); }
  });

  // Broker logins in the browser (OAuth code grant, Saxo). Tokens go straight into the encrypted file.
  const oauthOf = (id) => getVenue(id)?.oauth || null;
  const oauthGuard = [originCheck(allowedOrigins), requireToken, writeLimit, notRemote];
  r.post('/oauth/:id/login', ...oauthGuard, (req, res) => {
    try {
      const o = oauthOf(req.params.id);
      const e = String(req.body?.env || '');
      if (!o || !o.envs.includes(e)) throw new Error('Unknown login');
      if (demo) throw new Error('Demo mode: there is no real login');
      res.json({ success: true, url: o.login(e) });
    } catch (err) { fail(res, err); }
  });
  r.post('/oauth/:id/logout', ...oauthGuard, (req, res) => {
    try {
      const o = oauthOf(req.params.id);
      const e = String(req.body?.env || '');
      if (!o || !o.envs.includes(e)) throw new Error('Unknown login');
      o.logout(e);
      logger.info(`Configuration: ${req.params.id} ${e} login removed`);
      res.json({ success: true });
    } catch (err) { fail(res, err); }
  });
  // The broker sends the browser here; no token or origin to check on a redirect, so the one-time random `state` is the check.
  const callbackLimit = rateLimit({ max: 10, now });
  const page = (ok, text) => `<!doctype html><meta charset="utf-8"><title>Login</title><body style="font-family:sans-serif;max-width:32rem;margin:3rem auto">`
    + `<h1 style="font-size:1.3rem">${ok ? 'Logged in' : 'Login failed'}</h1><p>${text}</p><p><a href="/">Back to the dashboard</a></p></body>`;
  const esc = (t) => String(t).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  r.get('/oauth/:id/callback', callbackLimit, async (req, res) => {
    res.set('Cache-Control', 'no-store').set('Referrer-Policy', 'no-referrer').type('html');
    const o = oauthOf(req.params.id);
    if (!o) return res.status(404).send(page(false, 'Unknown login.'));
    if (req.query.error) return res.status(400).send(page(false, 'The login was cancelled or refused. Start it again in the Configuration section of the Settings tab.'));
    try {
      const e = await o.callback({ code: req.query.code, state: req.query.state });
      logger.info(`Configuration: ${req.params.id} ${e} login saved`);
      onApplied([]);
      res.send(page(true, `The ${esc(o.label?.(e) || e)} login is saved (encrypted). You can close this tab.`));
    } catch (err) {
      logger.warn(`Configuration: ${req.params.id} login failed: ${err.message}`);
      res.status(400).send(page(false, esc(err.message)));
    }
  });

  return {
    router: r,
    markStarted: () => { started = true; },
    restartNeeded,
  };
}
