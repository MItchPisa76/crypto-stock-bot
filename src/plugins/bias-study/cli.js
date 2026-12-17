/**
 * npm run bias -- --asset binance:BTC/USDT [--kind hour|week|monthDay|month|all] [--days 730] [--parts 2]
 *                  [--timeframe 1h] [--demo]
 * The bias study in the terminal, the same as the dashboard's Bias view. Read only: it never trades.
 */
import config from '../../config.js';
import logger from '../../logger.js';
import { parseAsset, getAssetParams, strategyParamsAs } from '../../assets.js';
import { startPlugins } from '../../core/plugins/boot.js';
import { compareCandles } from '../../backtest/history.js';
import { resolveStrategy, STRATEGY_NAMES } from '../../strategy/index.js';
import { directionFor } from '../../strategy/direction.js';
import { timeframeToMs } from '../../utils/time.js';
import { parseQuery } from './query.js';
import { biasReport, sideFor, KINDS } from './report.js';
import { windowFromValues } from './windows.js';
import { reportLines } from './print.js';

const HELP = `Usage: npm run bias -- --asset <venue:SYMBOL> [options]
  --kind <k>        hour | week | monthDay | month | all   (default: hour)
  --days <n>        history to study, 90-1825              (default: 730 for hours, 1825 for days and months)
  --parts <n>       sub-periods to compare, 2-4            (default: 2 = first and second half)
  --timeframe <tf>  15m | 30m | 1h | 4h | 1d               (default: 1h for hours, 1d for days and months)
  --demo            made-up prices, no network or keys`;

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) continue;
    const k = argv[i].slice(2);
    out[k] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
  }
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) return console.log(HELP);
  logger.silent = true; // only our own output
  config.crypto.testnet = false; // history from the real market, not the Binance testnet
  const plugins = await startPlugins(); // platforms added by plugins (etoro:...) and the direction hooks
  const asset = parseAsset(args.asset || config.assets[0]);
  const kinds = args.kind === 'all' ? KINDS : [args.kind || 'hour'];
  for (const kind of kinds) {
    const q = parseQuery({ id: asset.id, kind, days: args.days, parts: args.parts, timeframe: args.timeframe });
    if (q.error) throw new Error(q.error);
    const warnings = [];
    const { candles, params, timeframe } = await compareCandles(asset, q.days, warnings, null, { timeframe: q.timeframe });
    const bias = STRATEGY_NAMES.includes('bias') ? resolveStrategy(strategyParamsAs(asset, 'bias')).p : null;
    const direction = directionFor(plugins.registry.directions, asset);
    const result = biasReport(candles, {
      asset, kind, parts: q.parts, timeframeMs: timeframeToMs(timeframe), side: sideFor(direction), canTrade: !!bias,
      baseOpts: { strategy: bias || {}, risk: params.risk, timeframe, symbol: asset.symbol, assetType: asset.type, leverage: 1, startingEquity: 10_000 },
    });
    const strategy = { window: windowFromValues(bias), inUse: getAssetParams(asset).strategy.name === 'bias' };
    console.log(reportLines({ asset: asset.id, timeframe, warnings, strategy, ...result }).join('\n'));
    console.log('');
  }
}

main().catch((err) => { console.error(`Bias study failed: ${err.message}`); process.exit(1); });
