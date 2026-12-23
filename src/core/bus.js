/**
 * The event bus: plugins and the core tell each other what happened without importing each other.
 *
 * Event names in use: candle, signal, order, trade, position, alert, backtest (a finished strategy comparison:
 * { at, asset, timeframe, days, ...the /api/compare answer }), strategy-profile (ai-research asks the strategy-profiles
 * plugin to read or fill one named profile: { action, name, setup, reply }).
 * A listener that throws is logged and skipped; it never stops the others or the bot.
 */
export class Bus {
  constructor({ onError = () => {} } = {}) {
    this.listeners = new Map(); // event name -> [fn]
    this.onError = onError;
  }

  /** Listen to an event. Returns a function that stops listening. */
  on(event, fn) {
    if (typeof fn !== 'function') throw new Error(`bus.on("${event}"): the listener must be a function`);
    const list = this.listeners.get(event) || [];
    list.push(fn);
    this.listeners.set(event, list);
    return () => this.listeners.set(event, (this.listeners.get(event) || []).filter(f => f !== fn));
  }

  /** Tell every listener of `event`, in the order they started listening. */
  emit(event, data) {
    for (const fn of this.listeners.get(event) || []) {
      try { fn(data); } catch (err) { this.onError(event, err); }
    }
  }
}
