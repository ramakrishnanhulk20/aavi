// Covers the options db.ts hands to pg.Pool when PG-prefixed variables are set on the host.
// It does not open a connection, and it does not cover the SQL or the row shapes (see schema.test.ts).
import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const captured = vi.hoisted(() => ({ configs: [] as Record<string, unknown>[] }));

vi.mock("pg", () => {
  class Pool {
    constructor(config: Record<string, unknown>) {
      captured.configs.push(config);
    }
    on(): this {
      return this;
    }
    async query(): Promise<{ rows: unknown[] }> {
      return { rows: [] };
    }
  }
  return { default: { Pool, types: { setTypeParser: () => {} } } };
});

vi.mock("@vercel/functions", () => ({ attachDatabasePool: () => {} }));

const realEnv = process.env;

beforeEach(() => {
  captured.configs.length = 0;
  vi.resetModules();
  process.env = {
    ...realEnv,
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
  };
  delete process.env.PGOPTIONS;
});

afterEach(() => {
  process.env = realEnv;
});

async function builtConfig(): Promise<Record<string, unknown>> {
  const { readStoreRows } = await import("../src/db.ts");
  await readStoreRows();
  expect(captured.configs).toHaveLength(1);
  return captured.configs[0]!;
}

describe("store client config", () => {
  it("sets ssl explicitly, so PGSSLMODE cannot apply", async () => {
    const config = await builtConfig();
    expect(config.ssl).toEqual({ rejectUnauthorized: true });
  });

  it("holds the explicit values from DATABASE_URL and our own settings, whatever the PG variables say", async () => {
    const config = await builtConfig();
    expect(config).toMatchObject({
      host: "db.example.com",
      port: 5432,
      user: "reader",
      password: "secret",
      database: "store",
      ssl: { rejectUnauthorized: true },
      client_encoding: "UTF8",
      application_name: "aavi",
      replication: "false",
      sslnegotiation: "postgres",
      binary: false,
    });
    expect(typeof config.connectionTimeoutMillis).toBe("number");
    expect(config).not.toHaveProperty("connectionString");
    expect(config).not.toHaveProperty("options");
  });

  it("passes no PG-prefixed option name", async () => {
    const config = await builtConfig();
    for (const key of Object.keys(config)) {
      expect(key.toUpperCase().startsWith("PG")).toBe(false);
    }
  });

  it("gives pg's own parameter builder the explicit ssl and host", async () => {
    const config = await builtConfig();
    const require = createRequire(import.meta.url);
    const ConnectionParameters = require("pg/lib/connection-parameters") as new (
      config: Record<string, unknown>,
    ) => { ssl: unknown; host: string; port: number; user: string; database: string };
    const params = new ConnectionParameters(config);
    expect(params.host).toBe("db.example.com");
    expect(params.port).toBe(5432);
    expect(params.user).toBe("reader");
    expect(params.database).toBe("store");
    expect(params.ssl).toEqual({ rejectUnauthorized: true });
  });
});
