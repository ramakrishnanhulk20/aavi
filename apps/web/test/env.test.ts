// Does not cover: the IPv4-first DNS setting at import time, or how routes handle an EnvError.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  EnvError,
  databaseUrl,
  kvRestApiToken,
  kvRestApiUrl,
  socrataAppToken,
} from "../src/env";

const NAMES = ["DATABASE_URL", "KV_REST_API_URL", "KV_REST_API_TOKEN", "SOCRATA_APP_TOKEN"];
const realEnv = process.env;

function useEnv(values: Record<string, string>): string[] {
  const reads: string[] = [];
  process.env = new Proxy(values, {
    get(target, key) {
      if (typeof key === "string") reads.push(key);
      return target[key as string];
    },
  }) as NodeJS.ProcessEnv;
  return reads;
}

function failure(fn: () => unknown): EnvError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(EnvError);
    return error as EnvError;
  }
  throw new Error("expected an EnvError");
}

beforeEach(() => {
  process.env = { ...realEnv };
  for (const name of NAMES) delete process.env[name];
});

afterEach(() => {
  process.env = realEnv;
});

describe("env", () => {
  it("returns valid values", () => {
    useEnv({
      DATABASE_URL: "postgres://u:p@db.example.com:5432/aavi",
      KV_REST_API_URL: "https://kv.example.com",
      KV_REST_API_TOKEN: "tok123",
      SOCRATA_APP_TOKEN: "app456",
    });
    expect(databaseUrl()).toBe("postgres://u:p@db.example.com:5432/aavi");
    expect(kvRestApiUrl()).toBe("https://kv.example.com");
    expect(kvRestApiToken()).toBe("tok123");
    expect(socrataAppToken()).toBe("app456");
  });

  it("names the variable when a required one is missing or blank", () => {
    useEnv({ KV_REST_API_TOKEN: "   " });
    expect(failure(databaseUrl).variable).toBe("DATABASE_URL");
    expect(failure(databaseUrl).message).toContain("DATABASE_URL");
    expect(failure(kvRestApiUrl).variable).toBe("KV_REST_API_URL");
    expect(failure(kvRestApiToken).variable).toBe("KV_REST_API_TOKEN");
  });

  it("rejects malformed values and never puts the value in the error", () => {
    const secret = "s3cr3t-value";
    const cases: Array<[string, string, () => unknown]> = [
      ["DATABASE_URL", `mysql://user:${secret}@host/db`, databaseUrl],
      ["DATABASE_URL", `not a url ${secret}`, databaseUrl],
      ["KV_REST_API_URL", `http://${secret}.example.com`, kvRestApiUrl],
      ["KV_REST_API_URL", `${secret}`, kvRestApiUrl],
      ["KV_REST_API_TOKEN", `has ${secret} space`, kvRestApiToken],
    ];
    for (const [name, value, fn] of cases) {
      useEnv({ [name]: value });
      const error = failure(fn);
      expect(error.variable).toBe(name);
      expect(error.message).toContain(name);
      expect(error.message).not.toContain(secret);
      expect(String(error.stack)).not.toContain(secret);
    }
  });

  it("allows the Socrata token to be absent or blank", () => {
    useEnv({});
    expect(socrataAppToken()).toBeUndefined();
    useEnv({ SOCRATA_APP_TOKEN: "  " });
    expect(socrataAppToken()).toBeUndefined();
  });

  it("reads no variable other than its own four", () => {
    const reads = useEnv({
      DATABASE_URL: "postgresql://u:p@db.example.com/aavi",
      KV_REST_API_URL: "https://kv.example.com",
      KV_REST_API_TOKEN: "tok",
      SECRET_OTHER: "nope",
    });
    databaseUrl();
    kvRestApiUrl();
    kvRestApiToken();
    socrataAppToken();
    expect(reads.length).toBeGreaterThan(0);
    for (const name of reads) expect(NAMES).toContain(name);
  });
});
