// The browser enforces this on every response: the page can talk only to this site, and no other site can frame it.
// There is no script rule on purpose: Next.js puts each page's data in inline scripts, and a script rule would need a
// fresh nonce per request, which would make every page render on demand.
export const CONTENT_SECURITY_POLICY = [
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ')
