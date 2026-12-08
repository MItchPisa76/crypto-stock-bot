/** The texts of the paper-reset plugin (Telegram questions and replies), from the trader handle. */
import { usdAbs } from '../../utils/money.js';

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export const resetStatsQuestion = () =>
  'This resets the paper statistics: trades, win rate, realized profit and fees count from now on, and the account-value chart starts again. ' +
  'Cash, open positions and the trades list stay. Real money is not touched.';

export const resetStatsDone = (trader) => `Paper statistics reset: they count from now on.\n${trader.accountLine()}`;

export function freshAccountQuestion(trader) {
  const open = trader.paperPositions().length;
  return `This starts a fresh paper account: ${open ? `the ${plural(open, 'open paper position')} ${open === 1 ? 'is' : 'are'} closed, cash` : 'cash'}` +
    ` goes back to ${usdAbs(trader.paperAccount().startingEquity)}, and the paper trades and chart are cleared. ` +
    'The old account is backed up. Real money is not touched, and a halt stays until you resume.';
}

export function freshAccountDone(trader, { closed }) {
  return `Fresh paper account started${closed ? ` (${plural(closed, 'paper position')} closed)` : ''}.\n${trader.accountLine()}`;
}
