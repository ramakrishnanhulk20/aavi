export function httpsLink(value: unknown): string | null {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:') return null
    if (url.href.length > 300) return null
    return url.href
  } catch {
    return null
  }
}
