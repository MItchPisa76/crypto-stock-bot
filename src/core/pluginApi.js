/**
 * The object every plugin's register(api) receives. It is the only way a plugin adds something to the bot;
 * see docs/plugins.md for each call with an example. Plugins never import each other: they talk through
 * api.on / api.emit.
 *
 * Safety (stays in the core, a plugin cannot change it): live-order caps, the exchange stop after each buy,
 * risk limits and secret handling. beforeEntry can only refuse or shrink a buy.
 */
import { insertByOrder } from './plugins/hooks.js';
import { getPluginSetting } from '../settings.js';

const METHODS = ['get', 'post', 'put', 'delete'];
const ID = /^[a-z][a-z0-9-]{0,39}$/;

export function makePluginApi({ plugin, registry, bus, logger, config, registerVenue, addStrategy }) {
  const name = plugin.name;
  const adds = (what) => registry.plugins.find(p => p.name === name)?.adds.push(what);
  const fail = (msg) => { throw new Error(`plugin ${name}: ${msg}`); };
  const fn = (f, call) => { if (typeof f !== 'function') fail(`${call} needs a function`); return f; };

  return Object.freeze({
    name,
    config,
    logger,

    /** An exchange, broker or data source, with the venue interface of src/brokers/registry.js. */
    addVenue(venue) { registerVenue(venue); adds(`venue ${venue.id}`); },

    /** A strategy: { label, description, order, defaults, options, signal(closes, p, ctx), warmup(p), lines(closes, p), lineLabels(p) } (see src/strategy/registry.js). */
    addStrategy(id, strategy) { if (!ID.test(id)) fail(`bad strategy id "${id}"`); addStrategy(id, strategy); adds(`strategy ${id}`); },

    /** Before each buy: fn(ctx) -> undefined | { allow, scale, reasons, notes }. Lower order runs first. */
    beforeEntry(f, { order = 100 } = {}) { insertByOrder(registry.beforeEntry, { plugin: name, order, fn: fn(f, 'beforeEntry') }); adds('entry check'); },

    /**
     * Which way an asset may trade: fn(asset) -> 'long' | 'short' | 'both' (anything else = long).
     * Paper and backtests only: real money always stays long (src/strategy/direction.js).
     */
    direction(f) { registry.directions.push({ plugin: name, fn: fn(f, 'direction') }); adds('trade direction'); },

    /**
     * Allow leverage on an asset that has none without plugins (stocks, as with a CFD): fn(asset) -> true.
     * Paper positions opened by hand only, never above the leverage ceiling (MAX_LEVERAGE_CEILING).
     */
    leverage(f) { registry.leverage.push({ plugin: name, fn: fn(f, 'leverage') }); adds('leverage on stocks'); },

    /**
     * When a strategy's sell (or cover) signal would close a paper position: fn(ctx) -> undefined (sell, as without
     * plugins) | { hold: true, reason } (keep it) | { stop: price, reason } (keep it, tighten its stop to price).
     * The core only ever raises a long's stop (lowers a short's) and keeps it on the right side of the price;
     * the stop-loss, take-profit and trailing stop still close the position. Real money always sells on the signal.
     */
    exitSignal(f) { registry.exitSignals.push({ plugin: name, fn: fn(f, 'exitSignal') }); adds('sell signal choice'); },

    /** After each exit (sell), to observe it; it cannot change the exit. */
    afterExit(f) { registry.afterExit.push({ plugin: name, fn: fn(f, 'afterExit') }); adds('exit hook'); },

    /** Listen to or send an event: candle, signal, order, trade, position, alert. */
    on(event, f) { return bus.on(event, fn(f, 'on')); },
    emit(event, data) { bus.emit(event, data); },

    /** An HTTP route under /api. Writes (not GET) need the dashboard token unless { token: false }. */
    route(method, path, handler, { token = method !== 'get' } = {}) {
      const m = String(method).toLowerCase();
      if (!METHODS.includes(m)) fail(`route method must be one of ${METHODS.join(', ')}`);
      if (!/^\/[a-z0-9/:_-]*$/i.test(path)) fail(`route path "${path}" must start with / (it is mounted under /api)`);
      registry.routes.push({ plugin: name, method: m, path, handler: fn(handler, 'route'), token });
      adds(`route ${m.toUpperCase()} /api${path}`);
    },

    /**
     * A section of the runtime settings (GET/POST /api/settings, saved with the other settings).
     * validate(patch, current) -> new value, or throws a readable error. Returns a function giving the current value.
     */
    setting(section, { defaults, validate, view = (v) => v, restore = validate }) {
      if (!/^[a-z][a-zA-Z0-9]{0,39}$/.test(section)) fail(`bad settings section "${section}" (letters and digits, e.g. marketClose)`);
      registry.settings.push({ plugin: name, section, defaults, validate: fn(validate, 'setting validate'), view, restore: fn(restore, 'setting restore') });
      adds(`settings ${section}`);
      return () => getPluginSetting(section) ?? structuredClone(defaults);
    },

    /** A card in the Configuration section of the Settings tab (keys, passwords): the service format of src/secrets/catalog.js. */
    configCard(service) { registry.configCards.push({ plugin: name, service }); adds(`configuration card ${service.id}`); },

    /** A dashboard tab or panel; the client shows it only while the plugin is enabled. */
    tab({ id, label, order = 100 }) { registry.tabs.push({ plugin: name, id, label, order, kind: 'tab' }); adds(`tab ${id}`); },
    panel({ id, label, order = 100 }) { registry.tabs.push({ plugin: name, id, label, order, kind: 'panel' }); adds(`panel ${id}`); },
    /** A chart tool for the shown asset; the dashboard offers every loaded one in a picker above the chart. */
    chart({ id, label, order = 100 }) { registry.tabs.push({ plugin: name, id, label, order, kind: 'chart' }); adds(`chart ${id}`); },

    /** A notifier channel: { notify(event, text), status() }. */
    notifier(id, notifier) { registry.notifiers.push({ plugin: name, id, notifier }); adds(`notifier ${id}`); },

    /**
     * Told about each real-money order the bot places from a signal, read only: fn({ phase: 'placed' | 'filled' | 'failed',
     * id, side, signalPrice, plan, result, error, at }). result = the real position (buy) or the sell trade. plan = the paper assumptions for the same order (stop, take-profit,
     * trailing, fee and slippage). A copy: the order itself cannot be changed from here.
     */
    liveOrder(f) { registry.liveOrders.push({ plugin: name, fn: fn(f, 'liveOrder') }); adds('real-money order watch'); },

    /** A line in the Connections view: fn() -> [{ id, label, ok, detail }]. */
    connection(f) { registry.connections.push({ plugin: name, fn: fn(f, 'connection') }); adds('connection status'); },

    /**
     * Once the trader is ready: fn(trader) with a narrow handle (see src/core/traderHandle.js). fn may return
     * a function the core calls when the bot shuts down (to clear timers).
     */
    onTrader(f) { registry.onTrader.push({ plugin: name, fn: fn(f, 'onTrader') }); adds('trader hook'); },

    /** A field of the dashboard status (GET /api/status and the live updates): fn() -> a JSON value. */
    status(key, f) {
      if (!/^[a-z][a-zA-Z0-9]{0,39}$/.test(key)) fail(`bad status key "${key}"`);
      registry.status.push({ plugin: name, key, fn: fn(f, 'status') });
      adds(`status ${key}`);
    },

    /**
     * A small value kept in data/state.json across restarts, under its own top-level key.
     * get() -> the value to save; set(value) is called at start with the saved value (only when there is one).
     */
    saved(key, { get, set }) {
      if (!/^[a-z][a-zA-Z0-9]{0,39}$/.test(key)) fail(`bad saved key "${key}"`);
      registry.saved.push({ plugin: name, key, get: fn(get, 'saved get'), set: fn(set, 'saved set') });
      adds(`saved ${key}`);
    },

    /**
     * A Telegram command from the connected chat, e.g. 'reset_stats' for /reset_stats. run(trader, arg) -> the
     * reply text (trader = the narrow handle). With confirm(trader, arg) -> a question, the command asks first
     * and runs only after /confirm within 60 seconds. The built-in commands always win over a plugin's.
     */
    chatCommand(cmd, { description = '', confirm = null, run }) {
      if (!/^[a-z][a-z0-9_]{1,31}$/.test(cmd)) fail(`bad chat command "${cmd}" (lowercase letters, digits and _)`);
      if (confirm !== null) fn(confirm, 'chatCommand confirm');
      registry.chatCommands.push({ plugin: name, name: cmd, description, confirm, run: fn(run, 'chatCommand') });
      adds(`Telegram command /${cmd}`);
    },

    /** The Telegram commands every loaded plugin added (for the plugin that answers the chat). */
    chatCommands() { return registry.chatCommands.slice(); },

    /** An extra line in Telegram's /info for one position: fn(position) -> text or null (a copy of the position). */
    chatInfo(f) { registry.chatInfo.push({ plugin: name, fn: fn(f, 'chatInfo') }); adds('Telegram /info line'); },

    /** The /info lines every loaded plugin added (for the plugin that answers the chat). */
    chatInfoLines() { return registry.chatInfo.slice(); },

    /** A command line command: npm run plugin -- <name> [args]. run(args) may be async. */
    command(cmd, { description = '', run }) {
      if (!ID.test(cmd)) fail(`bad command name "${cmd}"`);
      registry.commands.push({ plugin: name, name: cmd, description, run: fn(run, 'command') });
      adds(`command ${cmd}`);
    },
  });
}
