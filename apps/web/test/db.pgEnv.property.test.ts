// Covers Property 16 on the real pg connection-parameter code, with no mock.
// It does not open a connection, and it does not check the URL rules or the four clients that use
// storeSettings (see storeSettings.test.ts and the scan test).
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const pg = require("pg") as {
  Client: new (config: Record<string, unknown>) => {
    binary: boolean;
    connectionParameters: Record<string, unknown>;
  };
};

type StoreSettings = (text: string | undefined, variable: string) => Record<string, unknown>;

async function load(): Promise<StoreSettings> {
  const mod = (await import("../db/storeSettings.mjs")) as { storeSettings: StoreSettings };
  return mod.storeSettings;
}

const source = readFileSync(require.resolve("pg/lib/connection-parameters"), "utf8");
// pg builds most names as 'PG' + key.toUpperCase() inside val('key', ...), so both forms are collected.
const literalNames = source.match(/\bPG[A-Z0-9_]+\b/g) ?? [];
const builtNames = [...source.matchAll(/\bval\(\s*['"]([a-z_0-9]+)['"]\s*,\s*config\s*\)/g)].map(
  (match) => "PG" + match[1]!.toUpperCase(),
);
const PG_NAMES = [...new Set([...literalNames, ...builtNames])].sort();

const URL_TEXT = "postgres://reader:fake-secret@db.example.com:5432/store";
const VARIABLE = "DATABASE_URL";

const realEnv = process.env;

function withEnv(pgValues: Record<string, string>): NodeJS.ProcessEnv {
  const env: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(realEnv)) {
    if (!key.toUpperCase().startsWith("PG")) env[key] = value;
  }
  return Object.assign(env, pgValues) as NodeJS.ProcessEnv;
}

beforeEach(() => {
  process.env = withEnv({});
});

afterEach(() => {
  process.env = realEnv;
});

const printable = fc.stringMatching(/^[ -~]{0,24}$/);

describe("Feature: m8-fixes-2, Property 16: The store client takes nothing from the PG environment", () => {
  it("finds PGOPTIONS among the names pg reads", () => {
    expect(PG_NAMES).toContain("PGOPTIONS");
    expect(PG_NAMES.length).toBeGreaterThan(5);
  });

  it("ignores every PG variable and refuses a non-empty PGOPTIONS", async () => {
    const storeSettings = await load();
    process.env = withEnv({});
    const baseline = new pg.Client(storeSettings(URL_TEXT, VARIABLE)).connectionParameters;

    await fc.assert(
      fc.property(fc.array(printable, { minLength: PG_NAMES.length, maxLength: PG_NAMES.length }), (values) => {
        const pgValues: Record<string, string> = {};
        PG_NAMES.forEach((name, index) => {
          pgValues[name] = values[index]!;
        });
        process.env = withEnv(pgValues);

        if (pgValues.PGOPTIONS !== "") {
          let message: string | null = null;
          try {
            storeSettings(URL_TEXT, VARIABLE);
          } catch (error) {
            message = (error as Error).message;
          }
          expect(message).not.toBeNull();
          expect(message).toContain("PGOPTIONS");
          // Short values can sit inside ordinary words of the message by chance, so only longer ones are checked.
          const value = pgValues.PGOPTIONS!;
          if (value.length >= 8) expect(message!.replaceAll("PGOPTIONS", "")).not.toContain(value);
          return;
        }

        const client = new pg.Client(storeSettings(URL_TEXT, VARIABLE));
        expect(client.binary).toBe(false);
        const params = client.connectionParameters;
        const keys = new Set([...Object.keys(params), ...Object.keys(baseline)]);
        keys.delete("binary");
        for (const key of keys) {
          expect(params[key], key).toEqual(baseline[key]);
        }
      }),
      { numRuns: 100 },
    );
  });
});
