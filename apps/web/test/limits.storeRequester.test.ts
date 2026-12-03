// Covers the store requester's size cap at its exact edge, through the public limits
// object and a stubbed fetch. It does not cover redirects, timeouts, streamed bodies
// split into chunks, or a live Redis.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLimits } from "../src/limits.ts";
import type { FallbackLimiter } from "../src/fallbackLimiter.ts";

const CAP = 100_000;

// A valid reply for the rate limit script, padded with trailing spaces to an exact length.
function replyOfLength(length: number): string {
  const core = JSON.stringify({ result: [5, 10] });
  return core + " ".repeat(length - core.length);
}

function fallbackThatDenies(): { fallback: FallbackLimiter; calls: () => number } {
  let calls = 0;
  const fallback = {
    allowClient: () => {
      calls += 1;
      return false;
    },
    allowLabel: () => {
      calls += 1;
      return false;
    },
  } as unknown as FallbackLimiter;
  return { fallback, calls: () => calls };
}

describe("store requester size cap", () => {
  beforeEach(() => {
    vi.stubEnv("KV_REST_API_URL", "https://store.example.test");
    vi.stubEnv("KV_REST_API_TOKEN", "token");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("accepts a body of exactly 100,000 characters", async () => {
    vi.stubGlobal("fetch", async () => new Response(replyOfLength(CAP)));
    const { fallback, calls } = fallbackThatDenies();
    const allowed = await createLimits({ fallback }).beforeRequest("census");
    expect(allowed).toBe(true);
    expect(calls()).toBe(0);
  });

  it("fails the call when the body is one character over", async () => {
    vi.stubGlobal("fetch", async () => new Response(replyOfLength(CAP + 1)));
    const { fallback, calls } = fallbackThatDenies();
    const allowed = await createLimits({ fallback }).beforeRequest("census");
    expect(allowed).toBe(false);
    expect(calls()).toBe(1);
  });
});
