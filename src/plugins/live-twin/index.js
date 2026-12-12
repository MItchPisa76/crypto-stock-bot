/**
 * live-twin plugin: paper vs real money. Every real-money buy gets a paper twin (twin.js) and each pair is compared
 * (compare.js); a pair that differs more than the limits in the settings section "liveTwin" is flagged with the
 * likely reason. Display only: it watches the real orders (api.liveOrder) and reads prices and trades through the
 * trader handle; it never places, changes or blocks an order.
 *
 * Shows in: the status field "liveTwin" (the Portfolio table marks flagged real trades, Inspect lists the reasons),
 * GET /api/live-twin, and optionally an alert per flagged trade (settings: alert).
 */
import { defaults, validate, restore } from './settings.js';
import { TwinBook } from './twin.js';

const limitsOf = (s) => ({ pricePct: s.pricePct, feePts: s.feePts, pnlPts: s.pnlPts });

export default function register(api) {
  const current = api.setting('liveTwin', { defaults: defaults(), validate, restore });
  const book = new TwinBook();
  let limits = '';
  const alerted = new Set(); // pairs already sent as an alert (by key), this run
  let trader = null;

  const keepLimits = () => {
    const l = JSON.stringify(limitsOf(current()));
    if (l !== limits) { limits = l; book.setLimits(limitsOf(current())); }
  };

  /** Send each newly flagged, finished pair once to the alert channels (when switched on). */
  const alert = (pairs) => {
    if (!trader || !current().alert) return;
    for (const p of pairs) {
      const key = `${p.id}|${p.openedAt}`;
      if (p.status !== 'closed' || !p.findings?.length || alerted.has(key)) continue;
      alerted.add(key);
      const lines = [`${p.id}: the real trade differs from its paper twin.`, ...p.findings.map((f) => `• ${f.text}`)];
      for (const c of trader.alertChannels()) if (c.configured) c.sendNow('Paper and real money differ', lines).catch((err) => api.logger.warn(`[live-twin] alert by ${c.label} failed: ${err.message}`));
    }
  };

  api.liveOrder((e) => { keepLimits(); alert(book.order(e)); });

  api.onTrader((t) => {
    trader = t;
    let first = true;
    const stop = t.onUpdate(() => {
      keepLimits();
      if (first) { first = false; book.dropGone(new Set(t.openPositions().filter((p) => p.live).map((p) => p.symbol))); }
      const changed = book.realTrades(t.realTrades());
      for (const p of book.pairs) {
        if (p.status !== 'open') continue;
        const price = t.assetState(p.id)?.lastPrice;
        if (price > 0) changed.push(...book.price(p.id, price));
      }
      alert(changed);
    });
    return stop;
  });

  api.saved('liveTwin', { get: () => book.snapshot(), set: (v) => book.restore(v) });

  const summary = () => {
    const pairs = book.view();
    return {
      open: pairs.filter((p) => p.status === 'open').length,
      checked: pairs.filter((p) => p.status === 'closed').length,
      flagged: pairs.filter((p) => p.findings?.length).length,
      limits: limitsOf(current()),
      pairs: pairs.slice(0, 50),
    };
  };
  api.status('liveTwin', summary);
  api.route('get', '/live-twin', (req, res) => res.json(summary()));
}
