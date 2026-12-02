export type RouteName = 'lookup' | 'count' | 'cities' | 'check';

// Each reason is one fixed word with one fixed status. Nothing from the request or
// from a library is ever copied into a body (C27).
export const REFUSALS = {
  method: 405,
  'cross-site': 403,
  origin: 403,
  'content-type': 415,
  'too-large': 413,
  'bad-body': 400,
  'bad-query': 400,
  'bad-source': 400,
  'no-client': 400,
} as const;

export type RefusalReason = keyof typeof REFUSALS;

export const TOO_MANY_REQUESTS_BODY = { state: 'refused', reason: 'too-many-requests' } as const;

const NO_STORE = 'no-store';
const COUNT_CACHE = 'public, s-maxage=600, stale-while-revalidate=60';
const CITIES_CACHE = 'public, s-maxage=300, stale-while-revalidate=60';

// A failed count or cities response is never cached (C50). Lookup and check are
// never cached, success or not (C39).
export function cacheControl(route: RouteName, ok: boolean): string {
  if (route === 'count') return ok ? COUNT_CACHE : NO_STORE;
  if (route === 'cities') return ok ? CITIES_CACHE : NO_STORE;
  return NO_STORE;
}

// No Access-Control-Allow-Origin is ever set, so no other site may read a reply (C44).
function baseHeaders(cache: string): Headers {
  const headers = new Headers();
  headers.set('Content-Type', 'application/json; charset=utf-8');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Cache-Control', cache);
  return headers;
}

export function jsonResponse(
  route: RouteName,
  body: unknown,
  ok = true,
  status = 200,
  cacheOverride?: string,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: baseHeaders(cacheOverride ?? cacheControl(route, ok)),
  });
}

// Refusals are never cached, on any route.
export function refusal(reason: RefusalReason): Response {
  return new Response(JSON.stringify({ state: 'refused', reason }), {
    status: REFUSALS[reason],
    headers: baseHeaders(NO_STORE),
  });
}

export function tooManyRequests(retryAfterSeconds: number): Response {
  const headers = baseHeaders(NO_STORE);
  headers.set('Retry-After', String(Math.max(1, Math.ceil(retryAfterSeconds))));
  return new Response(JSON.stringify(TOO_MANY_REQUESTS_BODY), { status: 429, headers });
}
