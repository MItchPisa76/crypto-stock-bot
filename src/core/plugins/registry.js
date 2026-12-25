/**
 * What the loaded plugins added, in one place the core can read: hooks, routes, settings, notifiers, tabs...
 * One registry per running bot (the server and the terminal bot each make one); tests make their own.
 * Venues and strategies are kept in their existing registries (src/brokers/registry.js, src/strategy/index.js).
 */
export class PluginRegistry {
  constructor() {
    this.plugins = [];        // { name, version, description, dir, adds: [what it registered] }
    this.beforeEntry = [];    // { plugin, order, fn }  sorted by order, then load order
    this.afterExit = [];      // { plugin, fn }
    this.routes = [];         // { plugin, method, path, handler, token }
    this.settings = [];       // { plugin, section, defaults, validate, view }
    this.configCards = [];    // { plugin, service }
    this.tabs = [];           // { plugin, id, label, order, kind: 'tab' | 'panel' | 'chart' }
    this.notifiers = [];      // { plugin, id, notifier }
    this.connections = [];    // { plugin, fn }
    this.commands = [];       // { plugin, name, description, run }
    this.onTrader = [];       // { plugin, fn }  fn(traderHandle) when the trader is ready; may return a stop function
    this.status = [];         // { plugin, key, fn }  a field of GET /api/status: fn() -> value
    this.saved = [];          // { plugin, key, get, set }  a field of data/state.json
    this.chatCommands = [];   // { plugin, name, description, confirm, run }  a Telegram command
    this.chatInfo = [];       // { plugin, fn }  fn(position) -> extra line for Telegram /info, or null
    this.directions = [];     // { plugin, fn }  fn(asset) -> 'long' | 'short' | 'both' (paper and backtest; real money only with every CFD lock, liveDesk.allowsShort)
    this.leverage = [];       // { plugin, fn }  fn(asset) -> true: leverage allowed on a stock (paper manual opens only)
    this.currenciesOff = [];  // ['EUR']: currencies whose plugin is switched off (plugin.json "currency", src/currencies.js)
    this.liveOrders = [];     // { plugin, fn }  fn(event): told about each real-money order the bot places (read only)
  }

  /** Remove everything a plugin registered here (used when its register() fails half way). */
  forget(name) {
    this.plugins = this.plugins.filter(p => p.name !== name);
    for (const k of ['beforeEntry', 'afterExit', 'routes', 'settings', 'configCards', 'tabs', 'notifiers', 'connections', 'commands', 'onTrader', 'status', 'saved', 'chatCommands', 'chatInfo', 'directions', 'leverage', 'liveOrders']) {
      this[k] = this[k].filter(x => x.plugin !== name);
    }
  }

  /** What one plugin added, for `npm run plugins:list` and /api/plugins. */
  addsOf(name) {
    return this.plugins.find(p => p.name === name)?.adds || [];
  }
}
