import { createHash } from "node:crypto";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import {
  CLIENT_LIMITS,
  createFallbackLimiter,
  type ClientRoute,
  type FallbackLimiter,
} from "./fallbackLimiter.ts";

export const COUNTER_TIMEOUT_MS = 1000;
export const WINDOW_SECONDS = 60;
export const LABEL_CAPS = { census: 300, epa: 30 } as const;
export const SPEC_KEY_CAP = 120;

export interface Limits {
  /** True when this client may make one more call to this route. */
  allowClient(route: ClientRoute, client: string): Promise<boolean>;
  /** The Gate. True when one more upstream call under this label fits in the window. */
  beforeRequest(label: string): Promise<boolean>;
}

export interface LimitsOptions {
  /** Tests inject a client. Production leaves this out and gets Redis.fromEnv(). */
  redis?: Redis;
  fallback?: FallbackLimiter;
  timeoutMs?: number;
}

export function labelCap(label: string): number {
  if (label === "census") return LABEL_CAPS.census;
  if (label === "epa") return LABEL_CAPS.epa;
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

export function createLimits(options: LimitsOptions = {}): Limits {
  const fallback = options.fallback ?? createFallbackLimiter();
  const timeoutMs = options.timeoutMs ?? COUNTER_TIMEOUT_MS;
  let redis: Redis | undefined = options.redis;
  const clientLimiters = new Map<ClientRoute, Ratelimit>();
  const labelLimiters = new Map<number, Ratelimit>();

  function store(): Redis {
    redis ??= Redis.fromEnv();
    return redis;
  }

  // Ratelimit sets an expiry on each key equal to its window, so entries do not outlive it.
  function build(prefix: string, tokens: number): Ratelimit {
    return new Ratelimit({
      redis: store(),
      limiter: Ratelimit.slidingWindow(tokens, `${WINDOW_SECONDS} s`),
      prefix,
      analytics: false,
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
        return fallback.allowLabel(label);
      }
    },
  };
}

let shared: Limits | undefined;

export function limits(): Limits {
  shared ??= createLimits();
  return shared;
}
