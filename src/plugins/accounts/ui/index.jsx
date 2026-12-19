/**
 * Dashboard part of the accounts plugin, found by client/src/pluginUi.js, shown only in a bot started by the
 * accounts gateway: the signed-in email and a Sign out link in the top bar (place 'top-bar'), and the Account
 * panel with Cancel account on the Settings tab (place 'settings-section').
 */
import AccountChip from './AccountChip.jsx'
import AccountSettings from './AccountSettings.jsx'

export default { panels: { 'top-bar': AccountChip, 'settings-section': AccountSettings } }
