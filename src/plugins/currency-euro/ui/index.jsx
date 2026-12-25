/** Dashboard part of the currency-euro plugin, found by client/src/pluginUi.js: its card in the place 'portfolio-currency'. */
import CurrencyCard from '../../../../client/src/components/CurrencyCard.jsx'

const COLOR = 'var(--slow)'

function EuroCard(props) {
  return <CurrencyCard {...props} color={COLOR} />
}
EuroCard.currency = 'EUR' // which positions and trades are counted in it
EuroCard.color = COLOR // its part of the share bar

export default {
  panels: { 'portfolio-currency': EuroCard },
}
