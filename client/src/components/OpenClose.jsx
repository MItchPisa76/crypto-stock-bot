/**
 * "Buy signal · Follow the trend" / "Stop-loss" + the signal that moved it: how a trade was opened or closed,
 * from client/src/tradeSignals.js. `what` = the { text, strategy } of openedText / closedText; "–" when unknown.
 * `plain` = the chip only (a table cell that names the strategy elsewhere).
 */
export default function OpenClose({ what, chip = '', plain = false }) {
  if (!what) return '–'
  return (
    <>
      <span className={`chip ${chip}`}>{what.text}</span>
      {what.strategy && !plain && <span className="open-close__strategy"> {what.strategy}</span>}
    </>
  )
}
