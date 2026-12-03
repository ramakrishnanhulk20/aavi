import { createHash } from "node:crypto";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis, type UpstashRequest, type UpstashResponse } from "@upstash/redis";
import { kvRestApiToken, kvRestApiUrl } from "./env.ts";
import {
  CLIENT_LIMITS,
  createFallbackLimiter,
  type ClientRoute,
  type FallbackLimiter,
} from "./fallbackLimiter.ts";

export const COUNTER_TIMEOUT_MS = 1000;
export const WINDOW_SECONDS = 60;
export const LABEL_CAPS = { census: 300, epa: 30, countRefresh: 6 } as const;
export const SPEC_KEY_CAP = 120;

export interface Limits {
  /** True when this client may make one more call to this route. */
  allowClient(route: ClientRoute, client: string): Promise<boolean>;
  /** The Gate. True when one more upstream call under this label fits in the window. */
  beforeRequest(label: string): Promise<boolean>;
}

export interface LimitsOptions {
  /** Tests inject a client. Production leaves this out and the client is built from env.ts. */
  redis?: Redis;
  fallback?: FallbackLimiter;
  timeoutMs?: number;
}

export function labelCap(label: string): number {
  if (label === "census") return LABEL_CAPS.census;
  if (label === "epa") return LABEL_CAPS.epa;
  if (label === "count-refresh") return LABEL_CAPS.countRefresh;
  return SPEC_KEY_CAP;
}

// Only the route or label and a digest reach the store, so no address,
// coordinates or confirm string can end up in a key (C40).
export function clientIdentifier(route: ClientRoute, client: string): string {
  return `${route}:${createHash("sha256").update(client).digest("hex")}`;
}

// Ratelimit's own timeout option allows the call when the store is slow.
// Here a slow store must fall back to the local limiter, so the race is ours.
function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("counter timeout")), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

const MAX_STORE_RESPONSE_CHARS = 100_000;

// Reads the body chunk by chunk and stops at the first chunk that takes the text past
// maxChars, so an endless or huge reply is never held in memory (C21). Exactly maxChars is accepted.
export async function readCapped(response: Response, maxChars: number): Promise<string> {
  if (response.body === null) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
    if (text.length > maxChars) {
      await reader.cancel().catch(() => undefined);
      throw new Error("store response too large");
    }
  }
  text += decoder.decode();
  if (text.length > maxChars) throw new Error("store response too large");
  return text;
}

interface Requester {
  request<TResult = unknown>(req: UpstashRequest): Promise<UpstashResponse<TResult>>;
}

// The @upstash/redis constructor reads UPSTASH_CONSOLE, VERCEL and AWS_REGION when it
// builds its own HTTP client. A requester of our own keeps the process to the four
// env.ts names. It sends the same REST calls, refuses redirects (a redirect could carry
// the token to another host) and bounds time and size (C21).
function storeRequester(url: string, token: string, timeoutMs: number): Requester {
  const base = url.replace(/\/$/, "");
  return {
    async request<TResult = unknown>(req: UpstashRequest): Promise<UpstashResponse<TResult>> {
      const target = [base, ...(req.path ?? []).map((part) => encodeURIComponent(part))].join("/");
      const response = await fetch(target, {
        method: "POST",
        headers: {
          ...req.headers,
          "Content-Type": "application/json",
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(req.body),
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      });
      const text = await readCapped(response, MAX_STORE_RESPONSE_CHARS);
      const parsed = JSON.parse(text) as UpstashResponse<TResult>;
      if (!response.ok) throw new Error(`store error: ${String(parsed.error ?? response.status)}`);
      return parsed;
    },
  };
}

export function createLimits(options: LimitsOptions = {}): Limits {
  const fallback = options.fallback ?? createFallbackLimiter();
  const timeoutMs = options.timeoutMs ?? COUNTER_TIMEOUT_MS;
  let redis: Redis | undefined = options.redis;
  const clientLimiters = new Map<ClientRoute, Ratelimit>();
  const labelLimiters = new Map<number, Ratelimit>();

  function store(): Redis {
    redis ??= new Redis(storeRequester(kvRestApiUrl(), kvRestApiToken(), timeoutMs));
    return redis;
  }

  // Ratelimit sets an expiry on each key equal to its window, so entries do not outlive it.
  function build(prefix: string, tokens: number): Ratelimit {
    return new Ratelimit({
      redis: store(),
      limiter: Ratelimit.slidingWindow(tokens, `${WINDOW_SECONDS} s`),
      prefix,
      analytics: false,
      enableTelemetry: false,
    });
  }

  function clientLimiter(route: ClientRoute): Ratelimit {
    let limiter = clientLimiters.get(route);
    if (limiter === undefined) {
      limiter = build(`aavi:client:${route}`, CLIENT_LIMITS[route]);
      clientLimiters.set(route, limiter);
    }
    return limiter;
  }

  function labelLimiter(cap: number): Ratelimit {
    let limiter = labelLimiters.get(cap);
    if (limiter === undefined) {
      limiter = build(`aavi:label:${cap}`, cap);
      labelLimiters.set(cap, limiter);
    }
    return limiter;
  }

  return {
    async allowClient(route, client) {
      try {
        const result = await withTimeout(
          clientLimiter(route).limit(clientIdentifier(route, client)),
          timeoutMs,
        );
        return result.success;
      } catch {
        return fallback.allowClient(route, client);
      }
    },
    async beforeRequest(label) {
      try {
        const result = await withTimeout(labelLimiter(labelCap(label)).limit(label), timeoutMs);
        return result.success;
      } catch {
        return fallback.allowLabel(label, labelCap(label));
      }
    },
  };
}

let shared: Limits | undefined;

export function limits(): Limits {
  shared ??= createLimits();
  return shared;
}
