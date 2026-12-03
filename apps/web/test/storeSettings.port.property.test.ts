// Covers Property 24 and the port cases of storeSettings against the real pg ConnectionParameters, with no mock.
// It does not open a connection, and it does not cover the other URL rules (see storeSettings.test.ts)
// or the clients that use storeSettings (see the scan test).
import { createRequire } from "node:module";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const pg = require("pg") as {
  Client: new (config: Record<string, unknown>) => {
    connectionParameters: Record<string, unknown>;
  };
};

type StoreSettings = (text: string | undefined, variable: string) => Record<string, unknown>;

async function load(): Promise<StoreSettings> {
  const mod = (await import("../db/storeSettings.mjs")) as { storeSettings: StoreSettings };
  return mod.storeSettings;
}

const VARIABLE = "DATABASE_URL";
const USER = "reader";
const PASSWORD = "fake-secret";
const HOST = "db.example.com";
const DATABASE = "store";

function urlWithPort(port: number): string {
  return `postgres://${USER}:${PASSWORD}@${HOST}:${port}/${DATABASE}`;
}

// Written here so the expected answer never comes from the code under test.
function portInRange(port: number): boolean {
  return Number.isInteger(port) && port >= 1 && port <= 65535;
}

function attempt(storeSettings: StoreSettings, text: string): { settings: Record<string, unknown> | null; message: string } {
  try {
    return { settings: storeSettings(text, VARIABLE), message: "" };
  } catch (error) {
    return { settings: null, message: (error as Error).message };
  }
}

const realEnv = process.env;

beforeEach(() => {
  const clean: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(realEnv)) {
    if (!key.toUpperCase().startsWith("PG")) clean[key] = value;
  }
  process.env = clean as NodeJS.ProcessEnv;
});

afterEach(() => {
  process.env = realEnv;
});

describe("Feature: m8-fixes-2, Property 24: A store URL is accepted only with a port from 1 to 65535", () => {
  it("accepts a URL if and only if its port is from 1 to 65535, and the error holds no part of the URL", async () => {
    const storeSettings = await load();
    const ports = fc.oneof(
      fc.integer({ min: 0, max: 70000 }),
      fc.constantFrom(0, 1, 5432, 65535, 65536, 65537, 99999),
    );
    await fc.assert(
      fc.property(ports, (port) => {
        const { settings, message } = attempt(storeSettings, urlWithPort(port));
        expect(settings !== null, `port ${port}`).toBe(portInRange(port));
        if (settings === null) {
          expect(message).toContain(VARIABLE);
          for (const part of [USER, PASSWORD, HOST, DATABASE]) expect(message).not.toContain(part);
        } else {
          expect(settings.port).toBe(port);
        }
      }),
      { numRuns: 200 },
    );
  });

  it("C23: refuses port 0, naming only the variable", async () => {
    const storeSettings = await load();
    const { settings, message } = attempt(storeSettings, urlWithPort(0));
    expect(settings).toBeNull();
    expect(message).toContain(VARIABLE);
    for (const part of [USER, PASSWORD, HOST, DATABASE]) expect(message).not.toContain(part);
  });

  it("C23: refuses port 65536, naming only the variable", async () => {
    const storeSettings = await load();
    const { settings, message } = attempt(storeSettings, urlWithPort(65536));
    expect(settings).toBeNull();
    expect(message).toContain(VARIABLE);
    for (const part of [USER, PASSWORD, HOST, DATABASE]) expect(message).not.toContain(part);
  });

  it("C49: with PGPORT set, the client uses the URL's port", async () => {
    const storeSettings = await load();
    process.env.PGPORT = "6543";
    const params = new pg.Client(storeSettings(urlWithPort(5433), VARIABLE)).connectionParameters;
    expect(params.port).toBe(5433);
  });

  it("C49: with PGPORT set and no port in the URL, the client uses 5432", async () => {
    const storeSettings = await load();
    process.env.PGPORT = "6543";
    const text = `postgres://${USER}:${PASSWORD}@${HOST}/${DATABASE}`;
    const params = new pg.Client(storeSettings(text, VARIABLE)).connectionParameters;
    expect(params.port).toBe(5432);
  });
});
