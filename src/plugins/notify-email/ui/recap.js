import { eventsText } from '../../../../client/src/components/plugins/alertText.js'

/** Recap line of the notify-email plugin on the Plugins tab, from the live status (`email`). Null while it is off. */
export function recap({ status }) {
  const e = status?.email
  if (!e) return null
  if (!e.configured) return 'Not set up yet (SMTP settings in .env)'
  return e.on ? `On, to ${e.to}: ${eventsText(e.events)}` : 'Off'
}
