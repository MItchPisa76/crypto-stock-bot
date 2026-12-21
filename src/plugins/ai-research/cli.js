/**
 * npm run ai-research -- --asset <id> [--provider gemini|openai] [--strategy <name>] [--days 365] [--rounds 5]
 *                        [--per-round 3] [--model <name>] [--url <bot address>] [--key <AI key>] [--save-profile]
 * An AI proposes strategy values, the bot backtests them, round after round (research.js). What the bot runs is
 * never changed; --save-profile puts the best values in the strategy profile "AI tests". The report is printed and saved in the data folder (ai-research/<time>.json).
 * Settings from .env: BOT_URL, BOT_AI_KEY, GEMINI_API_KEY / OPENAI_API_KEY, GEMINI_MODEL / OPENAI_MODEL.
 */
import '../../loadEnv.js';
import fs from 'node:fs';
import { dataPath } from '../../dataDir.js';
import { botClient } from './botClient.js';
import { makeLlm, pickProvider, PROVIDERS } from './llm.js';
import { runResearch, line } from './research.js';

const HELP = `Usage: npm run ai-research -- --asset <venue:SYMBOL> [options]
  --provider <p>    gemini | openai              (default: the one whose key is in .env, Gemini first)
  --strategy <s>    only this strategy           (default: the AI may try every strategy)
  --days <n>        history, 30-1825             (default: 365)
  --rounds <n>      rounds of proposals, 1-20    (default: 5)
  --per-round <n>   backtests per round, 1-5     (default: 3)
  --model <name>    the AI model                 (default: GEMINI_MODEL / OPENAI_MODEL, else ${PROVIDERS.gemini.model} / ${PROVIDERS.openai.model})
  --url <address>   the bot or account address   (default: BOT_URL, else http://localhost:3000)
  --key <key>       the AI key                   (default: BOT_AI_KEY)
  --save-profile    put the best values in the strategy profile "AI tests" (never the profile in use)
Without --asset it lists the account's assets.`;

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) continue;
    const k = argv[i].slice(2);
    out[k] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
  }
  return out;
}

const clamp = (v, lo, hi, def) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : def; };

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) return console.log(HELP);
  const bot = botClient({ url: args.url || process.env.BOT_URL || `http://localhost:${process.env.PORT || 3000}`, key: args.key || process.env.BOT_AI_KEY });
  if (!args.asset) {
    const account = await bot.account();
    console.log(`${HELP}\n\nAssets of this account:`);
    for (const a of account.assets) console.log(`  ${a.id}  (${a.strategy}, ${a.timeframe} candles)`);
    return;
  }
  const provider = pickProvider(args.provider);
  const p = PROVIDERS[provider];
  const llm = makeLlm({ provider, apiKey: process.env[p.keyEnv], model: args.model || process.env[p.modelEnv] });
  console.log(`AI: ${provider} ${llm.model}`);
  const report = await runResearch({
    bot, llm, asset: String(args.asset), strategy: args.strategy ? String(args.strategy) : null,
    days: clamp(args.days, 30, 1825, 365), rounds: clamp(args.rounds, 1, 20, 5), perRound: clamp(args['per-round'], 1, 5, 3),
    saveProfile: args['save-profile'] === true,
    log: (l) => console.log(l),
  });
  console.log('\nBest values found:');
  if (!report.best.length) console.log('  none good enough (see the notes)');
  for (const b of report.best) console.log(`  ${b.strategy} ${JSON.stringify(b.values)}${Object.keys(b.risk).length ? ` risk ${JSON.stringify(b.risk)}` : ''}\n    ${line(b)}\n    ${b.why}`);
  if (report.note) console.log(`\nThe AI's note: ${report.note}`);
  for (const n of report.notes) console.log(`- ${n}`);
  const file = dataPath('ai-research', `${report.at.replace(/[:.]/g, '-')}.json`);
  fs.mkdirSync(dataPath('ai-research'), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`\nReport saved: ${file}`);
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
