/**
 * strategy-profiles plugin: several named sets of strategies, signals and options for the same account.
 * A profile holds which strategy each asset follows and the strategy options (the position signals are
 * options of every strategy, so they come along). Switching puts a profile in place through the core
 * (trader.applyStrategySetup); the paper account, real-money positions, keys and connections never change.
 */
import { ProfileBook, cleanName } from './profiles.js';

export default function register(api) {
  const book = new ProfileBook();
  let trader = null; // the narrow handle, once the trader is ready
  let switching = false; // one switch at a time
  api.onTrader((t) => { trader = t; });
  api.panel({ id: 'top-bar', label: 'Strategy profile' }); // the picker in the top bar
  api.saved('strategyProfiles', { get: () => book.snapshot(), set: (v) => book.restore(v) });

  // the top bar and the Plugins tab read this
  api.status('strategyProfiles', () => ({ active: book.active, names: book.names() }));

  const answer = (res) => res.json({ success: true, active: book.active, profiles: book.list(trader.strategySetup()) });
  const failed = (res, err, code = 400) => res.status(code).json({ success: false, message: err.message });
  const ready = (res) => {
    if (trader) return true;
    res.status(503).json({ success: false, message: 'The bot is still starting.' });
    return false;
  };
  // a change to the list: saved with the state soon after
  const change = (res, fn) => {
    if (!ready(res)) return;
    try { fn(); } catch (err) { return failed(res, err); }
    trader.saveSoon();
    answer(res);
  };

  api.route('get', '/strategy-profiles', (req, res) => { if (ready(res)) answer(res); });

  // Another plugin (ai-research) reads or fills one named profile through the bus, never the one in use and never
  // a switch: { action: 'get' | 'put', name, setup, reply(answer) }. reply gets { name, exists, inUse, setup }
  // or { error }.
  api.on('strategy-profile', (req) => {
    const reply = typeof req?.reply === 'function' ? req.reply : () => {};
    try {
      if (!trader) throw new Error('The bot is still starting.');
      if (req.action === 'put') {
        book.put(req.name, req.setup);
        trader.saveSoon();
      } else if (req.action !== 'get') {
        throw new Error(`Unknown profile action "${req.action}"`);
      }
      const name = book.find(cleanName(req.name));
      const inUse = name !== null && name === book.active;
      reply({ name: name ?? cleanName(req.name), exists: name !== null, inUse, setup: name === null ? null : inUse ? trader.strategySetup() : book.setupOf(name) });
    } catch (err) {
      reply({ error: err.message });
    }
  });

  // { name, from: 'current' | 'defaults' }: a copy of the profile in use, or every strategy with its defaults
  api.route('post', '/strategy-profiles/create', (req, res) => change(res, () => {
    const from = req.body?.from === 'defaults' ? null : trader.strategySetup();
    book.create(req.body?.name, from);
  }));
  api.route('post', '/strategy-profiles/rename', (req, res) => change(res, () => book.rename(req.body?.name, req.body?.to)));
  api.route('post', '/strategy-profiles/delete', (req, res) => change(res, () => book.remove(req.body?.name)));

  api.route('post', '/strategy-profiles/switch', async (req, res) => {
    if (!ready(res)) return;
    if (switching) return failed(res, new Error('A switch is already running.'), 409);
    let name;
    try { name = book.find(cleanName(req.body?.name)) ?? cleanName(req.body?.name); } catch (err) { return failed(res, err); }
    if (name === book.active) return answer(res);
    switching = true;
    try {
      const current = trader.strategySetup();
      const target = book.setupOf(name); // throws for an unknown name
      await trader.applyStrategySetup(target);
      book.switched(name, current);
      api.logger.info(`[PROFILES] strategy profile "${name}" in use`);
    } catch (err) {
      return failed(res, err);
    } finally {
      switching = false;
    }
    trader.saveSoon();
    answer(res);
  });
}
