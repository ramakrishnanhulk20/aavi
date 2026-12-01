export const WINDOW_MS = 60_000;
export const LABEL_LIMIT = 20;
export const CLIENT_LIMITS = {
  lookup: 10,
  check: 5,
  count: 60,
  cities: 60,
} as const;
export const MAX_KEYS = 10_000;

export type ClientRoute = keyof typeof CLIENT_LIMITS;

export interface FallbackLimiter {
  /** True when one more call to this upstream label fits in the window. */
  allowLabel(label: string): boolean;
  /** True when one more call from this client to this route fits in the window. */
  allowClient(route: ClientRoute, client: string): boolean;
}

export interface FallbackLimiterOptions {
  now?: () => number;
  maxKeys?: number;
}

// When the key table is full of live entries, a new key is refused. The
// limiter fails closed so an outage of the Counter_Store never removes a limit.
export function createFallbackLimiter(options: FallbackLimiterOptions = {}): FallbackLimiter {
  const now = options.now ?? Date.now;
  const maxKeys = options.maxKeys ?? MAX_KEYS;
  const hits = new Map<string, number[]>();

  function prune(): void {
    const cutoff = now() - WINDOW_MS;
    for (const [key, times] of hits) {
      const last = times[times.length - 1];
      if (last === undefined || last <= cutoff) hits.delete(key);
    }
  }

  function take(key: string, limit: number): boolean {
    const t = now();
    const cutoff = t - WINDOW_MS;
    let times = hits.get(key);
    if (times === undefined) {
      if (hits.size >= maxKeys) {
        prune();
        if (hits.size >= maxKeys) return false;
      }
      times = [];
      hits.set(key, times);
    } else {
      let drop = 0;
      while (drop < times.length && (times[drop] as number) <= cutoff) drop += 1;
      if (drop > 0) times.splice(0, drop);
    }
    if (times.length >= limit) return false;
    times.push(t);
    return true;
  }

  return {
    allowLabel: (label) => take(`label\u0000${label}`, LABEL_LIMIT),
    allowClient: (route, client) => take(`client\u0000${route}\u0000${client}`, CLIENT_LIMITS[route]),
  };
}
