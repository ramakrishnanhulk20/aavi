// Covers which environment variable names the Site's store client reads when it builds
// itself. It does not cover the values it reads, the network, or env.ts's own validation
// (see env.test.ts).
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createLimits } from "../src/limits.ts";

const ALLOWED = ["DATABASE_URL", "KV_REST_API_URL", "KV_REST_API_TOKEN", "SOCRATA_APP_TOKEN"];
const realEnv = process.env;

function recordEnv(values: Record<string, string>): string[] {
  const reads: string[] = [];
  process.env = new Proxy(values, {
    get(target, key) {
      if (typeof key === "string") reads.push(key);
      return target[key as string];
    },
    has(target, key) {
      if (typeof key === "string") reads.push(key);
      return key in target;
    },
  }) as NodeJS.ProcessEnv;
  return reads;
}

afterEach(() => {
  process.env = realEnv;
  vi.unstubAllGlobals();
});

describe("store client environment reads", () => {
  // Property 21
  // **Validates: Requirements 10.3**
  it("reads no name outside the four env.ts names", async () => {
    vi.stubGlobal(
      "fetch",
      async () => {
        throw new Error("no network in this test");
      },
    );
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          UPSTASH_REDIS_REST_URL: fc.constantFrom("https://upstash.example.com"),
          UPSTASH_REDIS_REST_TOKEN: fc.constantFrom("upstash-token"),
          SOCRATA_APP_TOKEN: fc.option(fc.constantFrom("app"), { nil: undefined }),
        }),
        async (extra) => {
          const values: Record<string, string> = {
            KV_REST_API_URL: "https://kv.example.com",
            KV_REST_API_TOKEN: "tok",
            UPSTASH_REDIS_REST_URL: extra.UPSTASH_REDIS_REST_URL,
            UPSTASH_REDIS_REST_TOKEN: extra.UPSTASH_REDIS_REST_TOKEN,
          };
          if (extra.SOCRATA_APP_TOKEN !== undefined) values.SOCRATA_APP_TOKEN = extra.SOCRATA_APP_TOKEN;
          const reads = recordEnv(values);
          const limits = createLimits({ timeoutMs: 20 });
          await limits.beforeRequest("count-refresh");
          await limits.allowClient("count", "client-a");
          expect(reads.length).toBeGreaterThan(0);
          for (const name of reads) expect(ALLOWED).toContain(name);
          process.env = realEnv;
        },
      ),
      { numRuns: 10 },
    );
  });
});
