/** Dashboard parts of the paper-wallets plugin, found by client/src/pluginUi.js: the cash line in the Portfolio view, the same in its Settings dialog, and its recap. */
import PaperWallets from './PaperWallets.jsx'
import { recap } from './recap.js'

export default { panels: { 'portfolio-top': PaperWallets }, settings: PaperWallets, recap }
