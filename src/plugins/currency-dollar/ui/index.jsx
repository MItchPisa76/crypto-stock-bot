/** Dashboard part of the currency-dollar plugin, found by client/src/pluginUi.js: its card in the place 'portfolio-currency'. */
import CurrencyCard from '../../../../client/src/components/CurrencyCard.jsx'

const COLOR = 'var(--fast)'

function DollarCard(props) {
  return <CurrencyCard {...props} color={COLOR} />
}
DollarCard.currency = 'USD' // which positions and trades are counted in it
DollarCard.color = COLOR // its part of the share bar

export default {
  panels: { 'portfolio-currency': DollarCard },
}
