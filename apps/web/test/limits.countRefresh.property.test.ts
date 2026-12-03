// Covers the count-refresh label cap against an in-memory store that mirrors the sliding
// window script. It does not cover a live Redis, the count route's use of the label, or
// the fallback limiter.
import type { Redis } from "@upstash/redis";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFallbackLimiter } from "../src/fallbackLimiter.ts";
import { createLimits, labelCap } from "../src/limits.ts";

function fakeRedis(): Redis {
  const counts = new Map<string, number>();
  return {
    async eval(_script: string, k: string[], args: Array<number | string>) {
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
  } as unknown as Redis;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  // Thirty seconds into a window, so a run never straddles a boundary.
  vi.setSystemTime(new Date(1_800_000_000_000 - (1_800_000_000_000 % 60_000) + 30_000));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("count-refresh label", () => {
  it("has a cap of 6", () => {
    expect(labelCap("count-refresh")).toBe(6);
  });

  // Property 19
  // **Validates: Requirements 9.2, 9.6**
  it("admits at most 6 draws in one 60-second window, from any number of draws", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 40 }), async (draws) => {
        const limits = createLimits({ redis: fakeRedis(), fallback: createFallbackLimiter() });
        let admitted = 0;
        for (let i = 0; i < draws; i += 1) {
          if (await limits.beforeRequest("count-refresh")) admitted += 1;
        }
        expect(admitted).toBe(Math.min(draws, 6));
      }),
      { numRuns: 50 },
    );
  });

  // Feature: m8-fixes-2, Property 10
  // **Validates: Requirements 8.1, 8.2, 8.4, 8.5**
  // Calls the fallback limiter directly, because that is where a store outage lands.
  // It does not cover the route from a failing store to the fallback.
  it("fallback admits at most min(20, cap) draws in one window, for any label cap", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 1000 }), fc.integer({ min: 1, max: 2000 }), (cap, draws) => {
        const fallback = createFallbackLimiter();
        const allowLabel = fallback.allowLabel as (label: string, ownCap: number) => boolean;
        let admitted = 0;
        for (let i = 0; i < draws; i += 1) {
          if (allowLabel("some-label", cap)) admitted += 1;
        }
        expect(admitted).toBeLessThanOrEqual(Math.min(20, cap));
        expect(admitted).toBe(Math.min(20, cap, draws));
      }),
      { numRuns: 100 },
    );
  });

  it("refuses the seventh draw and leaves other labels alone", async () => {
    const limits = createLimits({ redis: fakeRedis(), fallback: createFallbackLimiter() });
    for (let i = 0; i < 6; i += 1) expect(await limits.beforeRequest("count-refresh")).toBe(true);
    expect(await limits.beforeRequest("count-refresh")).toBe(false);
    expect(await limits.beforeRequest("detroit")).toBe(true);
  });
});
