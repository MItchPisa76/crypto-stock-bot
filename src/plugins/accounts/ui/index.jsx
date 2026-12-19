/**
 * Dashboard part of the accounts plugin, found by client/src/pluginUi.js: the signed-in email and a Sign out
 * link in the top bar (place 'top-bar'), shown only in a bot started by the accounts gateway.
 */
import AccountChip from './AccountChip.jsx'

export default { panels: { 'top-bar': AccountChip } }
