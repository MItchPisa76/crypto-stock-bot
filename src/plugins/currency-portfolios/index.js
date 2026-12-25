/**
 * currency-portfolios: the Portfolio view split by currency (one card per currency plugin, currency-dollar and currency-euro, the others together), in the
 * dashboard place 'portfolio-top' (ui/). The server part only hands out the ECB's latest euro rates, needed to
 * compare the currencies with each other (core src/brokers/latestRates.js). Display only: the paper account stays one.
 */
import { LatestRates, MAX_CURRENCIES } from '../../brokers/latestRates.js';

export const PANEL = { id: 'portfolio-top', label: 'By currency' };

export default function register(api) {
  api.panel(PANEL);
  const rates = new LatestRates({ demo: !!api.config?.demo });

  // ?ccys=USD,GBP -> { rates: { USD: { rate: euro per unit, day } }, error? }; a currency without a rate is left out
  api.route('get', '/currency-portfolios/rates', async (req, res) => {
    const ccys = [...new Set(String(req.query.ccys || '').split(','))];
    if (ccys.length > MAX_CURRENCIES || !ccys.every((c) => /^[A-Z]{3}$/.test(c))) {
      res.status(400).json({ success: false, message: `ccys (like USD,GBP, at most ${MAX_CURRENCIES}) is needed` });
      return;
    }
    res.json(await rates.get(ccys));
  });
}
