/**
 * stop-display plugin: show the stop the bot really sells at now (trailing stop or raised stop included)
 * on the price chart, in the positions table and properties, and in Telegram /info. Display only.
 * The dashboard reads the switches from the status field "stopDisplay" (absent = plugin off).
 */
import { activeStop } from '../../risk/stops.js';
import { defaults, validate, restore } from './settings.js';
import { infoLine } from './info.js';

export default function register(api) {
  const current = api.setting('stopDisplay', { defaults: defaults(), validate, restore });
  api.status('stopDisplay', () => current());
  api.chatInfo((p) => (current().telegram ? infoLine(p, activeStop(p)) : null));
}
