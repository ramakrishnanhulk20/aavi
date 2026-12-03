// Covers limits.ts against an in-memory store that runs the real @upstash/ratelimit
// sliding window script logic. It does not cover a live Redis, the wiring of routes
// to these limits, or the fallback limiter's own window and key table rules.
import type { Redis } from "@upstash/redis";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CLIENT_LIMITS, createFallbackLimiter, type FallbackLimiter } from "../src/fallbackLimiter.ts";
import { clientIdentifier, createLimits, labelCap } from "../src/limits.ts";

// Ratelimit calls eval(script, keys, args) on any client that is not an Upstash host.
// This stub mirrors the sliding window script: [tokens, now, window, incrementBy].
function fakeRedis(): { redis: Redis; keys: string[]; calls: () => number } {
  const counts = new Map<string, number>();
  const keys: string[] = [];
  let calls = 0;
  const redis = {
    async eval(_script: string, k: string[], args: Array<number | string>) {
      calls += 1;
      keys.push(...k);
      const [tokens, now, windowSize, incrementBy] = args.map(Number) as [number, number, number, number];
      const [currentKey, previousKey] = k as [string, string];
      const current = counts.get(currentKey) ?? 0;
      const previous = counts.get(previousKey) ?? 0;
      const weighted = Math.floor((1 - (now % windowSize) / windowSize) * previous);
      if (weighted + current >= tokens) return [-1, tokens];
      const next = current + incrementBy;
      counts.set(currentKey, next);
      return [tokens - (next + weighted), tokens];
    },
  };
  return { redis: redis as unknown as Redis, keys, calls: () => calls };
}

function downRedis(): Redis {
  return {
    async eval() {
      throw new Error("store unreachable");
    },
  } as unknown as Redis;
}

function spyFallback(): FallbackLimiter & { client: ReturnType<typeof vi.fn>; label: ReturnType<typeof vi.fn> } {
  const real = createFallbackLimiter();
  const client = vi.fn(real.allowClient);
  const label = vi.fn(real.allowLabel);
  return { allowClient: client, allowLabel: label, client, label };
}

async function count(times: number, call: () => Promise<boolean>): Promise<boolean[]> {
  const out: boolean[] = [];
  for (let i = 0; i < times; i += 1) out.push(await call());
  return out;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  // Thirty seconds into a window, so a run never straddles a boundary.
  vi.setSystemTime(new Date(1_800_000_030_000 - (1_800_000_030_000 % 60_000) + 30_000));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("client limits", () => {
  for (const route of ["lookup", "check", "count", "cities"] as const) {
    it(`allows ${CLIENT_LIMITS[route]} calls a minute to ${route}, then refuses`, async () => {
      const { redis } = fakeRedis();
      const fallback = spyFallback();
      const limits = createLimits({ redis, fallback });
      const limit = CLIENT_LIMITS[route];
      const first = await count(limit, () => limits.allowClient(route, "client-a"));
      expect(first.every(Boolean)).toBe(true);
      expect(await limits.allowClient(route, "client-a")).toBe(false);
      expect(fallback.client).not.toHaveBeenCalled();
    });
  }

  it("has the per-route numbers 10, 5, 60 and 60", () => {
    expect(CLIENT_LIMITS).toEqual({ lookup: 10, check: 5, count: 60, cities: 60 });
  });

  it("counts each client and each route on its own", async () => {
    const { redis } = fakeRedis();
    const limits = createLimits({ redis, fallback: spyFallback() });
    await count(5, () => limits.allowClient("check", "client-a"));
    expect(await limits.allowClient("check", "client-a")).toBe(false);
    expect(await limits.allowClient("check", "client-b")).toBe(true);
    expect(await limits.allowClient("lookup", "client-a")).toBe(true);
  });

  it("allows the call again once the window has moved on", async () => {
    const { redis } = fakeRedis();
    const limits = createLimits({ redis, fallback: spyFallback() });
    await count(5, () => limits.allowClient("check", "client-a"));
    expect(await limits.allowClient("check", "client-a")).toBe(false);
    vi.setSystemTime(Date.now() + 120_000);
    expect(await limits.allowClient("check", "client-a")).toBe(true);
  });
});

describe("upstream label caps", () => {
  it("refuses the 301st census call in a window", async () => {
    const { redis } = fakeRedis();
    const limits = createLimits({ redis, fallback: spyFallback() });
    const first = await count(300, () => limits.beforeRequest("census"));
    expect(first.every(Boolean)).toBe(true);
    expect(await limits.beforeRequest("census")).toBe(false);
  });

  it("refuses the 31st epa call in a window", async () => {
    const { redis } = fakeRedis();
    const limits = createLimits({ redis, fallback: spyFallback() });
    const first = await count(30, () => limits.beforeRequest("epa"));
    expect(first.every(Boolean)).toBe(true);
    expect(await limits.beforeRequest("epa")).toBe(false);
  });

  it("refuses the 121st call to a spec key and counts each spec key on its own", async () => {
    const { redis } = fakeRedis();
    const limits = createLimits({ redis, fallback: spyFallback() });
    const first = await count(120, () => limits.beforeRequest("pittsburgh"));
    expect(first.every(Boolean)).toBe(true);
    expect(await limits.beforeRequest("pittsburgh")).toBe(false);
    expect(await limits.beforeRequest("dallas")).toBe(true);
  });

  it("does not let census traffic use up the epa or a spec key budget", async () => {
    const { redis } = fakeRedis();
    const limits = createLimits({ redis, fallback: spyFallback() });
    await count(300, () => limits.beforeRequest("census"));
    expect(await limits.beforeRequest("census")).toBe(false);
    expect(await limits.beforeRequest("epa")).toBe(true);
    expect(await limits.beforeRequest("denver")).toBe(true);
  });

  it("maps labels to caps", () => {
    expect(labelCap("census")).toBe(300);
    expect(labelCap("epa")).toBe(30);
    expect(labelCap("philadelphia")).toBe(120);
  });
});

describe("Counter_Store timeout", () => {
  it("falls back to the local limiter when the store takes longer than 1 second", async () => {
    const slow = { eval: () => new Promise(() => {}) } as unknown as Redis;
    const fallback = spyFallback();
    const limits = createLimits({ redis: slow, fallback });
    const pending = limits.allowClient("check", "client-a");
    await vi.advanceTimersByTimeAsync(999);
    expect(fallback.client).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(await pending).toBe(true);
    expect(fallback.client).toHaveBeenCalledTimes(1);
  });

  it("applies the same 1 second timeout to upstream labels", async () => {
    const slow = { eval: () => new Promise(() => {}) } as unknown as Redis;
    const fallback = spyFallback();
    const limits = createLimits({ redis: slow, fallback });
    const pending = limits.beforeRequest("epa");
    await vi.advanceTimersByTimeAsync(1000);
    expect(await pending).toBe(true);
    expect(fallback.label).toHaveBeenCalledWith("epa", 30);
  });

  it("honours a custom timeout", async () => {
    const slow = { eval: () => new Promise(() => {}) } as unknown as Redis;
    const fallback = spyFallback();
    const limits = createLimits({ redis: slow, fallback, timeoutMs: 50 });
    const pending = limits.beforeRequest("census");
    await vi.advanceTimersByTimeAsync(50);
    await pending;
    expect(fallback.label).toHaveBeenCalledTimes(1);
  });
});

describe("Counter_Store outage", () => {
  it("still limits a client through the fallback", async () => {
    const limits = createLimits({ redis: downRedis(), fallback: createFallbackLimiter() });
    const first = await count(10, () => limits.allowClient("lookup", "client-a"));
    expect(first.every(Boolean)).toBe(true);
    expect(await limits.allowClient("lookup", "client-a")).toBe(false);
    expect(await limits.allowClient("lookup", "client-b")).toBe(true);
  });

  it("still limits each client route through the fallback", async () => {
    const limits = createLimits({ redis: downRedis(), fallback: createFallbackLimiter() });
    for (const route of ["lookup", "check", "count", "cities"] as const) {
      const limit = CLIENT_LIMITS[route];
      const first = await count(limit, () => limits.allowClient(route, "client-a"));
      expect(first.every(Boolean)).toBe(true);
      expect(await limits.allowClient(route, "client-a")).toBe(false);
    }
  });

  it("still limits upstream labels through the fallback", async () => {
    const fallback = createFallbackLimiter();
    const limits = createLimits({ redis: downRedis(), fallback });
    for (const label of ["census", "epa", "pittsburgh"]) {
      const first = await count(20, () => limits.beforeRequest(label));
      expect(first.every(Boolean)).toBe(true);
      expect(await limits.beforeRequest(label)).toBe(false);
    }
  });
});

describe("keys sent to the store", () => {
  it("hold no address text, only the route and a digest", async () => {
    const { redis, keys } = fakeRedis();
    const limits = createLimits({ redis, fallback: spyFallback() });
    const address = "1600 Pennsylvania Ave NW, Washington, DC 20500";
    await limits.allowClient("lookup", address);
    await limits.beforeRequest("census");
    await limits.beforeRequest("dc");
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) {
      const lower = key.toLowerCase();
      expect(lower).not.toContain("pennsylvania");
      expect(lower).not.toContain("washington");
      expect(lower).not.toContain("1600");
      expect(lower).not.toContain("20500");
    }
    expect(keys.some((key) => key.includes(clientIdentifier("lookup", address)))).toBe(true);
  });

  it("hashes the client to a 64 character hex digest", () => {
    expect(clientIdentifier("check", "203.0.113.9")).toMatch(/^check:[0-9a-f]{64}$/);
    expect(clientIdentifier("check", "203.0.113.9")).toBe(clientIdentifier("check", "203.0.113.9"));
    expect(clientIdentifier("check", "203.0.113.9")).not.toBe(clientIdentifier("check", "203.0.113.10"));
  });
});
