/**
 * Dashboard parts of the strategy-profiles plugin, found by client/src/pluginUi.js: the profile picker in the
 * top bar (place 'top-bar'), and its Settings dialog and recap line on the Plugins tab.
 */
import ProfileSwitch from './ProfileSwitch.jsx'
import ProfilesSettings from './ProfilesSettings.jsx'
import { recap } from './text.js'

export default { settings: ProfilesSettings, recap, panels: { 'top-bar': ProfileSwitch } }
