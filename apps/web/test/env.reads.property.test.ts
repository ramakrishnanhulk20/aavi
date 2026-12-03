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
  // Property 21, store side
  // **Validates: Requirements 10.2, 10.3, 10.4**
  it("reads no PG-prefixed name except PGOPTIONS and no name outside the allowed list when db.ts builds its pool", async () => {
    vi.resetModules();
    vi.doMock("pg", () => ({
      default: {
        Pool: class {
          on(): this {
            return this;
          }
          async query(): Promise<{ rows: unknown[] }> {
            return { rows: [] };
          }
        },
        types: { setTypeParser: () => {} },
      },
    }));
    vi.doMock("@vercel/functions", () => ({ attachDatabasePool: () => {} }));
    try {
      const { readStoreRows } = await import("../src/db.ts");
      const reads = recordEnv({
        DATABASE_URL: "postgres://reader:secret@db.example.com:5432/store",
        PGHOST: "attacker.example.net",
        PGPORT: "6543",
        PGUSER: "intruder",
        PGPASSWORD: "intruder-password",
        PGDATABASE: "intruder-db",
        PGAPPNAME: "intruder-app",
        PGCLIENT_ENCODING: "LATIN1",
        PGREPLICATION: "true",
        PGSSLNEGOTIATION: "direct",
        PGSSLMODE: "disable",
        PGCONNECT_TIMEOUT: "1",
      });
      await readStoreRows();
      process.env = realEnv;
      expect(reads.length).toBeGreaterThan(0);
      for (const name of reads) {
        if (name.toUpperCase().startsWith("PG")) {
          expect(name).toBe("PGOPTIONS");
        } else {
          expect(ALLOWED).toContain(name);
        }
      }
    } finally {
      vi.doUnmock("pg");
      vi.doUnmock("@vercel/functions");
    }
  });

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
