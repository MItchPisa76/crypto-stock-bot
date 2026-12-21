/**
 * Dashboard part of the entry-euro plugin, found by client/src/pluginUi.js: the entry value in euro under the
 * entry price of each row in the positions table (place 'ledger-entry' in LedgerTable.jsx).
 */
import EntryEuro from './EntryEuro.jsx'

export default {
  panels: { 'ledger-entry': EntryEuro },
}
