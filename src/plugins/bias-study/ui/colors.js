// The colors of the Bias view you can change in its Settings dialog (client/src/pluginColors.js): theme variables.
export const COLORS = [
  { var: '--gain', label: 'Bars of slots that went up on average' },
  { var: '--loss', label: 'Bars of slots that went down on average' },
  { var: '--price', label: 'Cumulative curve of the whole history' },
  { var: '--fast', label: 'Cumulative curve of the first sub-period' },
  { var: '--slow', label: 'Cumulative curve of the second sub-period' },
  { var: '--warn', label: "The bias strategy's window (and a third sub-period)" },
]
