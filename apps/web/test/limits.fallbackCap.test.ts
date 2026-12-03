// Covers the per-instance fallback cap when the Counter_Store fails: each label gets
// the smaller of 20 and its own cap. It does not cover the fallback window or key
// table rules, the client limits, or a live Redis.
import type { Redis } from "@upstash/redis";
import { describe, expect, it } from "vitest";
import { createFallbackLimiter, fallbackCap } from "../src/fallbackLimiter.ts";
import { createLimits, labelCap } from "../src/limits.ts";

function failingRedis(): Redis {
  const fail = async (): Promise<never> => {
    throw new Error("store unreachable");
  };
  return { eval: fail, evalsha: fail } as unknown as Redis;
}

async function draws(times: number, call: () => Promise<boolean>): Promise<boolean[]> {
  const out: boolean[] = [];
  for (let i = 0; i < times; i += 1) out.push(await call());
  return out;
}

describe("fallbackCap", () => {
  it("is the smaller of 20 and the label's own cap", () => {
    expect(fallbackCap(6)).toBe(6);
    expect(fallbackCap(20)).toBe(20);
    expect(fallbackCap(21)).toBe(20);
    expect(fallbackCap(300)).toBe(20);
  });
});

describe("fallback limiter with a label's own cap", () => {
  it("refuses the 7th draw for a label whose own cap is 6", () => {
    const limiter = createFallbackLimiter();
    for (let i = 0; i < 6; i += 1) expect(limiter.allowLabel("count-refresh", 6)).toBe(true);
    expect(limiter.allowLabel("count-refresh", 6)).toBe(false);
  });

  it("stops at 20 for a label whose own cap is above 20", () => {
    const limiter = createFallbackLimiter();
    for (let i = 0; i < 20; i += 1) expect(limiter.allowLabel("census", 300)).toBe(true);
    expect(limiter.allowLabel("census", 300)).toBe(false);
  });
});

describe("Counter_Store whose eval and evalsha throw", () => {
  it("refuses the 7th count-refresh draw", async () => {
    const limits = createLimits({ redis: failingRedis(), fallback: createFallbackLimiter() });
    const first = await draws(6, () => limits.beforeRequest("count-refresh"));
    expect(first.every(Boolean)).toBe(true);
    expect(await limits.beforeRequest("count-refresh")).toBe(false);
  });

  it("gives each label min(20, its own cap) draws", async () => {
    for (const label of ["count-refresh", "epa", "census", "pittsburgh"]) {
      const limits = createLimits({ redis: failingRedis(), fallback: createFallbackLimiter() });
      const allowed = Math.min(20, labelCap(label));
      const first = await draws(allowed, () => limits.beforeRequest(label));
      expect(first.every(Boolean), label).toBe(true);
      expect(await limits.beforeRequest(label), label).toBe(false);
    }
  });

  it("keeps the count-refresh cap of 6 apart from the other labels", async () => {
    const limits = createLimits({ redis: failingRedis(), fallback: createFallbackLimiter() });
    await draws(6, () => limits.beforeRequest("count-refresh"));
    expect(await limits.beforeRequest("count-refresh")).toBe(false);
    expect(await limits.beforeRequest("epa")).toBe(true);
  });
});
