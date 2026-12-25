/**
 * entry-euro: the value of each entry in euro in the positions list (the dashboard place 'ledger-entry', under the
 * entry price, ui/). The server part only hands out the ECB's daily euro rates (rates.js). Display only.
 */
import { EuroRates } from './rates.js';

export const PANEL = { id: 'ledger-entry', label: 'Entry in euro' };

export default function register(api) {
  if (!api.currenciesOff?.().includes('EUR')) api.panel(PANEL); // with the euro switched off no euro amount is shown
  const rates = new EuroRates({ demo: !!api.config?.demo });

  // ?ccy=USD&from=2026-03-01 -> { ccy, rates: { day: euro per unit } } (or { ccy, fixed } for EUR and in demo)
  api.route('get', '/entry-euro', async (req, res) => {
    const ccy = String(req.query.ccy || '');
    const from = String(req.query.from || '');
    if (!/^[A-Z]{3}$/.test(ccy) || !/^\d{4}-\d{2}-\d{2}$/.test(from)) {
      res.status(400).json({ success: false, message: 'ccy (like USD) and from (YYYY-MM-DD) are needed' });
      return;
    }
    res.json(await rates.get(ccy, from));
  });
}
