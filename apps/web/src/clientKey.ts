import { ipAddress } from '@vercel/functions'
import ipaddr from 'ipaddr.js'

// The address comes only from the platform helper. A header read here would let a visitor pick their own key.
// IPv6 is grouped to its /64 because one subscriber usually holds a whole /64 and can rotate inside it.
export function clientKey(request: Request): string | null {
  const raw = ipAddress(request)
  if (typeof raw !== 'string' || raw === '') {
    // next dev has no platform address. One shared key lets a single developer look things up locally.
    // Production and test still refuse, so a deployed request with no address is never given a key.
    return process.env.NODE_ENV === 'development' ? 'dev-local' : null
  }

  let parsed: ipaddr.IPv4 | ipaddr.IPv6
  try {
    parsed = ipaddr.parse(raw)
  } catch {
    return null
  }

  if (parsed.kind() === 'ipv4') return parsed.toString()

  const v6 = parsed as ipaddr.IPv6
  if (v6.isIPv4MappedAddress()) return v6.toIPv4Address().toString()

  const prefix = v6.parts.slice(0, 4).map((part) => part.toString(16))
  return `${prefix.join(':')}::/64`
}
