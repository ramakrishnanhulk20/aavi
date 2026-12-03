import { stepLimit } from './deadline.js';
import type { Deps } from './types.js';

export const TIMEOUT_MS = 10_000;
export const MAX_BODY_BYTES = 1_048_576;
export const MAX_REDIRECTS = 3;

export type FailReason =
  | 'scheme'
  | 'timeout'
  | 'too-large'
  | 'tls'
  | 'redirect-host'
  | 'redirect-limit'
  | 'http-status'
  | 'network'
  | 'bad-json';

// A failure carries a reason code and nothing else. Geocoder URLs hold the visitor's
// address, so no URL, header or body may ever travel in an error value (C40).
export type GuardResult = { ok: true; text: string } | { ok: false; reason: FailReason };
export type GuardJsonResult = { ok: true; value: unknown } | { ok: false; reason: FailReason };

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

const TLS_CODE = /^(CERT_|ERR_TLS_|ERR_SSL_|DEPTH_ZERO_SELF_SIGNED_CERT$|UNABLE_TO_VERIFY_LEAF_SIGNATURE$|SELF_SIGNED_CERT_IN_CHAIN$|UNABLE_TO_GET_ISSUER_CERT|ERROR_IN_CERT)/;

class Failure extends Error {
  constructor(readonly reason: FailReason) {
    super(reason);
  }
}

function errorCode(error: unknown): string {
  if (typeof error !== 'object' || error === null) return '';
  const own = (error as { code?: unknown }).code;
  const cause = (error as { cause?: unknown }).cause;
  const inner = typeof cause === 'object' && cause !== null ? (cause as { code?: unknown }).code : undefined;
  if (typeof inner === 'string') return inner;
  return typeof own === 'string' ? own : '';
}

function classifyError(error: unknown, timedOut: boolean): FailReason {
  if (error instanceof Failure) return error.reason;
  if (timedOut) return 'timeout';
  if (TLS_CODE.test(errorCode(error))) return 'tls';
  const name = typeof error === 'object' && error !== null ? (error as { name?: unknown }).name : undefined;
  if (name === 'AbortError' || name === 'TimeoutError') return 'timeout';
  return 'network';
}

function parseHttps(text: string, base?: string): URL | null {
  try {
    const url = base === undefined ? new URL(text) : new URL(text, base);
    return url.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

async function readCapped(response: Response, aborted: Promise<never>): Promise<string> {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    void response.body?.cancel().catch(() => {});
    throw new Failure('too-large');
  }
  if (response.body === null) return '';

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      // The race makes the timer win even when the transport never settles a read.
      const step = await Promise.race([reader.read(), aborted]);
      if (step.done) break;
      total += step.value.byteLength;
      if (total > MAX_BODY_BYTES) throw new Failure('too-large');
      chunks.push(step.value);
    }
  } catch (error) {
    void reader.cancel().catch(() => {});
    throw error;
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8').decode(bytes);
}

function withoutAccept(headers: Readonly<Record<string, string>> | undefined): Record<string, string> {
  const kept: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers ?? {})) {
    if (name.toLowerCase() !== 'accept') kept[name] = value;
  }
  return kept;
}

// The only function in the package that calls fetch.
export async function guardedFetch(
  url: string,
  deps: Pick<Deps, 'fetch' | 'deadline'> = {},
  timeoutMs: number = TIMEOUT_MS,
  headers?: Readonly<Record<string, string>>,
): Promise<GuardResult> {
  let current = parseHttps(url);
  if (current === null) return { ok: false, reason: 'scheme' };

  // The deadline comes from the caller and is never created here, or each call would restart the clock (C21).
  const limit = stepLimit(deps.deadline, timeoutMs);
  if (limit <= 0) return { ok: false, reason: 'timeout' };

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, limit);

  const aborted = new Promise<never>((_resolve, reject) => {
    controller.signal.addEventListener('abort', () => reject(new Failure('timeout')), { once: true });
  });
  aborted.catch(() => {});

  try {
    const doFetch = deps.fetch ?? globalThis.fetch;
    let redirects = 0;
    for (;;) {
      const response = await Promise.race([
        doFetch(current.href, {
          redirect: 'manual',
          signal: controller.signal,
          // Header names are case-insensitive, so every spelling of accept is dropped.
          headers: { ...withoutAccept(headers), accept: 'application/json' },
        }),
        aborted,
      ]);

      if (REDIRECT_STATUSES.has(response.status)) {
        void response.body?.cancel().catch(() => {});
        const location = response.headers.get('location');
        if (location === null) return { ok: false, reason: 'http-status' };
        const target = parseHttps(location, current.href);
        if (target === null) {
          // An unparseable target or a non-https one is refused before any request.
          let parsable = true;
          try {
            new URL(location, current.href);
          } catch {
            parsable = false;
          }
          return { ok: false, reason: parsable ? 'scheme' : 'redirect-host' };
        }
        if (target.host !== current.host) return { ok: false, reason: 'redirect-host' };
        if (redirects >= MAX_REDIRECTS) return { ok: false, reason: 'redirect-limit' };
        redirects += 1;
        current = target;
        continue;
      }

      if (response.status < 200 || response.status > 299) {
        void response.body?.cancel().catch(() => {});
        return { ok: false, reason: 'http-status' };
      }

      return { ok: true, text: await readCapped(response, aborted) };
    }
  } catch (error) {
    return { ok: false, reason: classifyError(error, timedOut) };
  } finally {
    clearTimeout(timer);
  }
}

export async function guardedJson(
  url: string,
  deps: Pick<Deps, 'fetch' | 'deadline'> = {},
  timeoutMs: number = TIMEOUT_MS,
  headers?: Readonly<Record<string, string>>,
): Promise<GuardJsonResult> {
  const result = await guardedFetch(url, deps, timeoutMs, headers);
  if (!result.ok) return result;
  if (result.text.length === 0) return { ok: false, reason: 'bad-json' };
  try {
    return { ok: true, value: JSON.parse(result.text) as unknown };
  } catch {
    return { ok: false, reason: 'bad-json' };
  }
}
