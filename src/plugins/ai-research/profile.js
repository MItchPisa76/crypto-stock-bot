/**
 * The AI's own strategy profile ("AI tests"): the only thing an AI may change. It lives in the strategy-profiles
 * plugin (asked through the bus event 'strategy-profile', since plugins never import each other) and is never the
 * profile in use: the bot keeps trading with the owner's setup until the owner switches to it in the top bar.
 *
 * A setup is the trader's strategySetup(): { strategies: { assetId: name }, strategyOptions: { defaults:
 * { strategy: values }, assets: { assetId: { strategy: values } } } }.
 */
import { STRATEGIES, STRATEGY_NAMES, checkOptions } from '../../strategy/index.js';

export const PROFILE_NAME = 'AI tests';

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const copy = (v) => structuredClone(v);

/** Ask the strategy-profiles plugin; null when it is off (nobody answered). */
export function askProfiles(emit, req) {
  let answer = null;
  emit('strategy-profile', { ...req, reply: (a) => { answer = a; } });
  return answer;
}

/**
 * The setup after the AI's changes, checked. Throws a readable error.
 * @param base     the setup to start from (the AI profile, or a copy of the one in use)
 * @param changes  { assets: { id: { strategy, values } }, defaults: { strategy: values } }
 *                 values = the option values to set ({} or null = back to the strategy's defaults on that asset)
 * @param assetIds the watched assets
 * @param strategyNow  id -> the strategy the asset follows now (for an asset the profile gives no strategy)
 */
export function applyChanges(base, changes = {}, { assetIds = [], strategyNow = () => null } = {}) {
  if (!isObject(changes)) throw new Error('changes must be an object: { assets: {...}, defaults: {...} }.');
  const setup = {
    strategies: isObject(base?.strategies) ? copy(base.strategies) : {},
    strategyOptions: {
      defaults: isObject(base?.strategyOptions?.defaults) ? copy(base.strategyOptions.defaults) : {},
      assets: isObject(base?.strategyOptions?.assets) ? copy(base.strategyOptions.assets) : {},
    },
  };
  const known = (name) => {
    if (!STRATEGY_NAMES.includes(name)) throw new Error(`Unknown strategy "${name}": use one of ${STRATEGY_NAMES.join(', ')}.`);
    return name;
  };
  for (const [strategy, values] of Object.entries(changes.defaults ?? {})) {
    known(strategy);
    const checked = checkOptions(STRATEGIES[strategy], values ?? {});
    if (Object.keys(checked).length) setup.strategyOptions.defaults[strategy] = { ...(setup.strategyOptions.defaults[strategy] || {}), ...checked };
    else delete setup.strategyOptions.defaults[strategy];
  }
  for (const [id, change] of Object.entries(changes.assets ?? {})) {
    if (!assetIds.includes(id)) throw new Error(`Unknown asset "${id}". Use an id from getAccount.`);
    if (!isObject(change)) throw new Error(`assets["${id}"] must be { strategy, values }.`);
    if (change.strategy != null) setup.strategies[id] = known(String(change.strategy));
    const strategy = setup.strategies[id] || strategyNow(id);
    if (!strategy || !STRATEGIES[strategy]) throw new Error(`Name the strategy for "${id}".`);
    if (change.values === undefined) continue;
    const checked = checkOptions(STRATEGIES[strategy], change.values ?? {});
    const own = setup.strategyOptions.assets[id] || {};
    if (Object.keys(checked).length) own[strategy] = { ...(own[strategy] || {}), ...checked };
    else delete own[strategy];
    if (Object.keys(own).length) setup.strategyOptions.assets[id] = own;
    else delete setup.strategyOptions.assets[id];
  }
  return setup;
}

/** The profile in words an AI reads: per asset its strategy and own values, the changed defaults. */
export function profileView(answer, assetIds = [], strategyNow = () => null) {
  const setup = answer?.setup || { strategies: {}, strategyOptions: { defaults: {}, assets: {} } };
  return {
    name: PROFILE_NAME,
    exists: !!answer?.exists,
    inUse: !!answer?.inUse,
    assets: assetIds.map((id) => {
      const strategy = setup.strategies?.[id] || strategyNow(id);
      return { id, strategy, ownValues: setup.strategyOptions?.assets?.[id]?.[strategy] ?? {} };
    }),
    defaults: setup.strategyOptions?.defaults ?? {},
    note: answer?.inUse
      ? 'This profile is in use now, so it cannot be changed from here: the owner switches to another profile first.'
      : 'Changes here never touch what the bot runs. The owner tries it by switching to this profile in the top bar (paper), and back.',
  };
}
