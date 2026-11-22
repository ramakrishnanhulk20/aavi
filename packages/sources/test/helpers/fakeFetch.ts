// Scripted stand-in for fetch. It never opens a socket, so the suite stays offline.
// Failure cases are built here on purpose: a live service cannot be made to fail on cue,
// and a recorded fixture of a failure would go stale without anyone noticing.

export const OVERSIZE_BYTES = 1_048_577;

export type Fault =
  | 'transport-error'
  | 'timeout'
  | 'server-error'
  | 'malformed-json'
  | 'empty-body'
  | 'oversize-body'
  | 'certificate-error'
  | 'throw'
  | 'stalled-body';

export interface Scripted {
  status?: number;
  headers?: Record<string, string>;
  /** Raw text or bytes sent as the body. */
  body?: string | Uint8Array;
  /** Serialised with JSON.stringify when `body` is absent. */
  json?: unknown;
  /** Milliseconds before the response resolves. Uses setTimeout, so fake timers control it. */
  latencyMs?: number;
  fault?: Fault;
  /** Convenience for a redirect: sets status 302 and a location header. */
  redirectTo?: string;
}

export type Route = (url: URL, call: number) => Scripted | undefined;

export interface FakeFetch {
  fetch: typeof fetch;
  /** Every URL requested, in order, as the caller wrote it. */
  readonly urls: string[];
  /** Header set of each request, index-aligned with `urls`. Names are lower-case. */
  readonly requestHeaders: Array<Record<string, string>>;
  readonly calls: () => number;
  readonly inFlight: () => number;
  readonly peakInFlight: () => number;
}

function abortError(): Error {
  const e = new Error('aborted');
  e.name = 'AbortError';
  return e;
}

function wait(ms: number, signal: AbortSignal | null | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function neverEnds(signal: AbortSignal | null | undefined): Promise<never> {
  return new Promise((_, reject) => {
    if (signal?.aborted) return reject(abortError());
    signal?.addEventListener('abort', () => reject(abortError()), { once: true });
  });
}

function streamOf(
  chunks: Uint8Array[],
  stall: boolean,
  signal: AbortSignal | null | undefined,
): ReadableStream<Uint8Array> {
  let i = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (i < chunks.length) {
        controller.enqueue(chunks[i++]);
        return;
      }
      if (!stall) {
        controller.close();
        return;
      }
      // Headers arrived but the body never finishes, so only the caller's timer can end it.
      return new Promise<void>((_, reject) => {
        const fail = () => {
          const e = abortError();
          controller.error(e);
          reject(e);
        };
        if (signal?.aborted) return fail();
        signal?.addEventListener('abort', fail, { once: true });
      }).catch(() => undefined);
    },
  });
}

function bytesOf(s: Scripted): Uint8Array {
  if (s.body instanceof Uint8Array) return s.body;
  if (typeof s.body === 'string') return new TextEncoder().encode(s.body);
  if (s.json !== undefined) return new TextEncoder().encode(JSON.stringify(s.json));
  return new Uint8Array(0);
}

/** Split into several chunks so a size cap has to be enforced while streaming, not after. */
function chunked(bytes: Uint8Array, size = 16_384): Uint8Array[] {
  if (bytes.length === 0) return [];
  const out: Uint8Array[] = [];
  for (let at = 0; at < bytes.length; at += size) out.push(bytes.subarray(at, at + size));
  return out;
}

export function createFakeFetch(route: Route): FakeFetch {
  const urls: string[] = [];
  const requestHeaders: Array<Record<string, string>> = [];
  let calls = 0;
  let inFlight = 0;
  let peak = 0;

  const fake = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const signal = init?.signal;
    const call = calls++;
    urls.push(raw);
    // Headers on a Request object apply first, and init.headers replace them, as in real fetch.
    const sent = new Headers(input instanceof Request ? input.headers : undefined);
    new Headers(init?.headers).forEach((value, name) => sent.set(name, value));
    requestHeaders.push(Object.fromEntries(sent.entries()));
    inFlight++;
    peak = Math.max(peak, inFlight);
    try {
      const scripted = route(new URL(raw), call);
      if (!scripted) {
        // An unrouted URL is a test bug, and a loud failure beats a silent default answer.
        throw new Error('fakeFetch: no route for request');
      }
      if (scripted.latencyMs) await wait(scripted.latencyMs, signal);

      switch (scripted.fault) {
        case 'throw':
          throw new Error('fake exception');
        case 'transport-error':
          throw new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } });
        case 'certificate-error':
          throw new TypeError('fetch failed', { cause: { code: 'CERT_HAS_EXPIRED' } });
        case 'timeout':
          return await neverEnds(signal);
        default:
      }

      let status = scripted.status ?? 200;
      const headers = new Headers(scripted.headers);
      if (scripted.redirectTo !== undefined) {
        status = scripted.status ?? 302;
        headers.set('location', scripted.redirectTo);
      }

      let bytes: Uint8Array;
      let stall = false;
      switch (scripted.fault) {
        case 'server-error':
          status = 500;
          bytes = bytesOf(scripted);
          break;
        case 'malformed-json':
          bytes = new TextEncoder().encode('{"features": [');
          break;
        case 'empty-body':
          bytes = new Uint8Array(0);
          break;
        case 'oversize-body':
          bytes = new Uint8Array(OVERSIZE_BYTES).fill(0x20);
          break;
        case 'stalled-body':
          bytes = bytesOf(scripted);
          stall = true;
          break;
        default:
          bytes = bytesOf(scripted);
      }

      if (stall && signal?.aborted) throw abortError();
      const body = status === 204 || status === 205 ? null : streamOf(chunked(bytes), stall, signal);
      return new Response(body, { status, headers });
    } finally {
      inFlight--;
    }
  };

  return {
    fetch: fake as typeof fetch,
    urls,
    requestHeaders,
    calls: () => calls,
    inFlight: () => inFlight,
    peakInFlight: () => peak,
  };
}

/** Body of exactly `n` bytes of JSON-safe whitespace, for the size-cap boundary. */
export function bodyOfSize(n: number): Uint8Array {
  return new Uint8Array(n).fill(0x20);
}
