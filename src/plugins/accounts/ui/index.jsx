/**
 * Dashboard part of the accounts plugin, found by client/src/pluginUi.js, shown only in a bot started by the
 * accounts gateway: the signed-in email and a Sign out link in the top bar (place 'top-bar'), and the Account
 * panel with Cancel account on the Settings tab (place 'settings-section'). In a public bot (Public access,
 * paper only) the top bar says so with End session, and place 'app' keeps the setup in the browser.
 */
import AccountChip from './AccountChip.jsx'
import AccountSettings from './AccountSettings.jsx'
import GuestStart from './GuestStart.jsx'

// 'app' = GuestStart: only in a public bot (Public access, paper only), keeps its setup in the browser
export default { panels: { 'top-bar': AccountChip, 'settings-section': AccountSettings, app: GuestStart } }
