/**
 * The gateway's public addresses (ACCOUNTS_PUBLIC_URL). One address, as before, or several separated by
 * commas (for example https://bot.example.com,http://localhost:3000). The first one is the main address.
 *
 * A request is answered on the address it arrived on: its Host header picks the matching address from the
 * list, so after the Google sign-in the browser comes back to that same address, not to the main one.
 * A Host that is not on the list gets the main address. Only listed addresses are ever used, so a made-up
 * Host header can never send anyone to another site.
 */

/** 'https://a.com/, http://localhost:3000' -> ['https://a.com', 'http://localhost:3000'] */
export function parseAddresses(text) {
  return String(text || '').split(',').map((a) => a.trim().replace(/\/+$/, '')).filter(Boolean);
}

/** The listed address whose host is the request's Host header, else the first (main) one. */
export function addressFor(req, list) {
  const host = String(req?.headers?.host || '').toLowerCase();
  return list.find((address) => hostOf(address) === host) || list[0];
}

function hostOf(address) {
  try {
    return new URL(address).host.toLowerCase();
  } catch {
    return '';
  }
}
