/** Words shared by the alert plugins' recap lines (notify-email, notify-telegram): the alerts a channel sends. */
const EVENT_NAMES = { trade: 'buys and sells', approval: 'orders waiting for you', signal: 'signals' }

export const eventsText = (list) => (list?.length ? list.map((e) => EVENT_NAMES[e] || e).join(', ') : 'nothing chosen')
